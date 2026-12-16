<?php
/**
 * Media Picker — backend API (single file, zero configuration).
 *
 * Storage:  <this directory>/uploads   (created automatically)
 * Public URLs are derived from this script's own URL, so the folder can live anywhere.
 *
 * Endpoints (all JSON; success => {"ok":true,"data":…}, failure => {"ok":false,"error":{"code","message"}})
 *
 *   GET    ?action=init            session token, limits, allowed types
 *   GET    ?action=list            path=<folder>
 *   GET    ?action=tree            nested folder tree
 *   GET    ?action=search          q=<text>&path=<folder>
 *   POST   ?action=upload          multipart: folder=<folder>, files[]=…
 *   POST   ?action=create_folder   {path, name}
 *   PATCH  ?action=rename_file     {path, name}
 *   PATCH  ?action=rename_folder   {path, name}
 *   PATCH  ?action=move            {paths:[…], destination}
 *   DELETE ?action=delete_file     {paths:[…]}
 *   DELETE ?action=delete_folder   {path, recursive}
 *
 * Hosts that block PATCH/DELETE can send POST with "X-HTTP-Method-Override: PATCH|DELETE".
 *
 * Security summary
 *   - Whitelisted extensions + finfo MIME verification + image decoding check.
 *   - File names are normalised (dots inside the base name are removed, so "x.php.jpg" cannot exist).
 *   - Every path is validated segment by segment and resolved with realpath() inside the storage root.
 *   - State-changing requests require a session-bound CSRF token and a same-origin request.
 *   - uploads/.htaccess is generated to disable script execution (Apache).
 *     nginx users: add   location ^~ /path/to/uploads/ { location ~ \.(php|phtml|phar)$ { return 403; } }
 *   - ACCESS CONTROL: see mp_authorize() below and connect it to your application's login.
 *
 * Requires PHP 7.4+ with the fileinfo extension.
 */
declare(strict_types=1);

ini_set('display_errors', '0');
error_reporting(E_ALL);

const MP_MAX_FILE_BYTES = 25 * 1024 * 1024; // hard application limit (server ini limits may be lower)
const MP_MAX_DEPTH      = 8;                // maximum folder nesting
const MP_MAX_RESULTS    = 200;              // search result cap
const MP_MAX_TREE_NODES = 1500;             // folder tree cap
const MP_MAX_BATCH      = 100;              // items per delete/move request
const MP_MAX_UPLOADS    = 20;               // files per upload request
const MP_MAX_PIXELS     = 80000000;         // reject absurd image dimensions

/* ------------------------------------------------------------------ */
/*  ACCESS CONTROL HOOK                                                */
/* ------------------------------------------------------------------ */

/**
 * Decide whether the current visitor may use the media library.
 * $action is one of: init, list, tree, search, upload, create_folder,
 * rename_file, rename_folder, move, delete_file, delete_folder.
 *
 * The default allows any same-origin visitor. In production, return false for
 * anyone who is not signed in, e.g.:
 *
 *   session_name('YOUR_APP_SESSION'); session_start();
 *   return !empty($_SESSION['user_id']);
 *
 * and optionally restrict write actions to administrators.
 */
function mp_authorize(string $action): bool
{
    return true;
}

/* ------------------------------------------------------------------ */
/*  Infrastructure                                                     */
/* ------------------------------------------------------------------ */

final class MpError extends Exception
{
    public $status;
    public $errorCode;

    public function __construct(int $status, string $errorCode, string $message)
    {
        parent::__construct($message);
        $this->status = $status;
        $this->errorCode = $errorCode;
    }
}

final class Mp
{
    public static $root = '';
    public static $baseUrl = '';
    public static $csrf = '';
}

function mp_send(int $status, array $payload): void
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function mp_fail(MpError $e): void
{
    mp_send($e->status, ['ok' => false, 'error' => ['code' => $e->errorCode, 'message' => $e->getMessage()]]);
}

set_exception_handler(static function (Throwable $e): void {
    if ($e instanceof MpError) {
        mp_fail($e);
    }
    error_log('[media-picker] ' . $e);
    mp_fail(new MpError(500, 'internal_error', 'Something went wrong on the server.'));
});

/** Allowed types: extension => [kind, canonical mime, accepted detected mimes]. SVG is excluded on purpose (script-capable). */
function mp_types(): array
{
    static $t = null;
    if ($t !== null) {
        return $t;
    }
    $ooxml = ['application/zip', 'application/x-zip-compressed'];
    $t = [
        'jpg'  => ['image', 'image/jpeg', ['image/jpeg']],
        'jpeg' => ['image', 'image/jpeg', ['image/jpeg']],
        'png'  => ['image', 'image/png', ['image/png']],
        'gif'  => ['image', 'image/gif', ['image/gif']],
        'webp' => ['image', 'image/webp', ['image/webp']],
        'avif' => ['image', 'image/avif', ['image/avif']],
        'bmp'  => ['image', 'image/bmp', ['image/bmp', 'image/x-ms-bmp']],
        'mp4'  => ['video', 'video/mp4', ['video/mp4']],
        'webm' => ['video', 'video/webm', ['video/webm', 'audio/webm']],
        'mov'  => ['video', 'video/quicktime', ['video/quicktime']],
        'mp3'  => ['audio', 'audio/mpeg', ['audio/mpeg', 'audio/mp3']],
        'wav'  => ['audio', 'audio/wav', ['audio/wav', 'audio/x-wav', 'audio/vnd.wave']],
        'ogg'  => ['audio', 'audio/ogg', ['audio/ogg', 'application/ogg', 'video/ogg']],
        'm4a'  => ['audio', 'audio/mp4', ['audio/mp4', 'audio/x-m4a', 'video/mp4']],
        'pdf'  => ['document', 'application/pdf', ['application/pdf']],
        'txt'  => ['document', 'text/plain', ['text/plain']],
        'csv'  => ['document', 'text/csv', ['text/plain', 'text/csv', 'application/csv']],
        'docx' => ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                   array_merge(['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], $ooxml)],
        'xlsx' => ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                   array_merge(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], $ooxml)],
        'pptx' => ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
                   array_merge(['application/vnd.openxmlformats-officedocument.presentationml.presentation'], $ooxml)],
        'zip'  => ['archive', 'application/zip', $ooxml],
    ];
    return $t;
}

/* ---- small string helpers (mbstring optional) ---- */

function mp_len(string $s): int
{
    return function_exists('mb_strlen') ? mb_strlen($s, 'UTF-8') : strlen($s);
}

function mp_substr(string $s, int $n): string
{
    return function_exists('mb_substr') ? mb_substr($s, 0, $n, 'UTF-8') : substr($s, 0, $n);
}

function mp_contains(string $haystack, string $needle): bool
{
    return function_exists('mb_stripos') ? mb_stripos($haystack, $needle, 0, 'UTF-8') !== false
                                         : stripos($haystack, $needle) !== false;
}

function mp_is_utf8(string $s): bool
{
    return preg_match('//u', $s) === 1;
}

/* ---- bootstrap: storage, hardening, URL base ---- */

function mp_boot(): void
{
    $storage = __DIR__ . '/uploads';
    if (!is_dir($storage) && !@mkdir($storage, 0755, true) && !is_dir($storage)) {
        throw new MpError(500, 'storage_unavailable', 'The uploads directory could not be created.');
    }
    $root = realpath($storage);
    if ($root === false || !is_writable($root)) {
        throw new MpError(500, 'storage_unavailable', 'The uploads directory is not writable.');
    }
    Mp::$root = $root;

    $htaccess = $root . DIRECTORY_SEPARATOR . '.htaccess';
    if (!file_exists($htaccess)) {
        @file_put_contents($htaccess, mp_htaccess(), LOCK_EX);
    }

    $script = str_replace('\\', '/', (string) ($_SERVER['SCRIPT_NAME'] ?? '/api.php'));
    Mp::$baseUrl = rtrim(str_replace('\\', '/', dirname($script)), '/') . '/uploads';
}

function mp_htaccess(): string
{
    return <<<'HTACCESS'
# Generated by Media Picker. Blocks script execution and directory listing.
Options -Indexes -ExecCGI -Includes
<IfModule mod_php.c>
  php_flag engine off
</IfModule>
<IfModule mod_php7.c>
  php_flag engine off
</IfModule>
<IfModule mod_php8.c>
  php_flag engine off
</IfModule>
RemoveHandler .php .phtml .php3 .php4 .php5 .php7 .php8 .pht .phar .phps .cgi .pl .py .sh .shtml
RemoveType .php .phtml .php3 .php4 .php5 .php7 .php8 .pht .phar .phps
<FilesMatch "(?i)\.(php[0-9]?|phtml|phar|pht|phps|cgi|pl|py|sh|asp|aspx|jsp|shtml|htaccess|htpasswd)$">
  <IfModule mod_authz_core.c>
    Require all denied
  </IfModule>
  <IfModule !mod_authz_core.c>
    Order allow,deny
    Deny from all
  </IfModule>
</FilesMatch>
<IfModule mod_headers.c>
  Header set X-Content-Type-Options "nosniff"
  <FilesMatch "(?i)\.(zip|docx|xlsx|pptx|csv)$">
    Header set Content-Disposition "attachment"
  </FilesMatch>
</IfModule>

HTACCESS;
}

/* ---- request guards ---- */

function mp_assert_same_origin(): void
{
    $site = strtolower((string) ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? ''));
    if ($site !== '' && $site !== 'same-origin' && $site !== 'none') {
        throw new MpError(403, 'forbidden', 'Cross-origin requests are not allowed.');
    }
    $origin = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
    if ($origin === '' || $origin === 'null') {
        return;
    }
    $parts = parse_url($origin);
    $originHost = strtolower(($parts['host'] ?? '') . (isset($parts['port']) ? ':' . $parts['port'] : ''));
    $hosts = [strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''))];
    if (!empty($_SERVER['HTTP_X_FORWARDED_HOST'])) {
        $hosts[] = strtolower(trim(explode(',', (string) $_SERVER['HTTP_X_FORWARDED_HOST'])[0]));
    }
    if (!in_array($originHost, $hosts, true)) {
        throw new MpError(403, 'forbidden', 'Cross-origin requests are not allowed.');
    }
}

/** Starts the (dedicated) session if needed, returns the CSRF token, and releases the session lock. */
function mp_csrf_token(): string
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https';
        ini_set('session.use_strict_mode', '1');
        session_name('MPSESSID');
        session_set_cookie_params([
            'lifetime' => 0,
            'path'     => '/',
            'secure'   => $https,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        if (!@session_start()) {
            throw new MpError(500, 'session_unavailable', 'A server session could not be started.');
        }
    }
    if (empty($_SESSION['mp_csrf']) || !is_string($_SESSION['mp_csrf'])) {
        $_SESSION['mp_csrf'] = bin2hex(random_bytes(32));
    }
    $token = $_SESSION['mp_csrf'];
    session_write_close(); // do not serialise parallel uploads behind the session lock
    return $token;
}

function mp_input(): array
{
    $in = $_GET;
    $type = (string) ($_SERVER['CONTENT_TYPE'] ?? '');
    if (stripos($type, 'application/json') === 0) {
        $raw = file_get_contents('php://input', false, null, 0, 262144);
        if ($raw !== false && trim($raw) !== '') {
            $json = json_decode($raw, true);
            if (!is_array($json)) {
                throw new MpError(400, 'bad_json', 'The request body is not valid JSON.');
            }
            $in = array_merge($in, $json);
        }
    } else {
        $in = array_merge($in, $_POST);
    }
    return $in;
}

function mp_str(array $in, string $key, string $default = ''): string
{
    if (!isset($in[$key])) {
        return $default;
    }
    if (!is_string($in[$key])) {
        throw new MpError(400, 'bad_request', "Parameter '$key' must be a string.");
    }
    return $in[$key];
}

/** Accepts "paths": [...] or a single "path". */
function mp_paths(array $in): array
{
    $list = [];
    if (isset($in['paths'])) {
        if (!is_array($in['paths'])) {
            throw new MpError(400, 'bad_request', "Parameter 'paths' must be a list.");
        }
        $list = array_values($in['paths']);
    } elseif (isset($in['path'])) {
        $list = [$in['path']];
    }
    if (!$list) {
        throw new MpError(400, 'bad_request', 'No items were specified.');
    }
    if (count($list) > MP_MAX_BATCH) {
        throw new MpError(400, 'too_many', 'Too many items in one request.');
    }
    foreach ($list as $p) {
        if (!is_string($p) || $p === '') {
            throw new MpError(400, 'bad_request', 'Invalid item path.');
        }
    }
    return $list;
}

/* ---- paths ---- */

/** Validates a client-supplied relative path and returns it normalised ('' = root). */
function mp_rel(string $rel): string
{
    $rel = trim(str_replace('\\', '/', $rel), '/');
    if ($rel === '') {
        return '';
    }
    if (strlen($rel) > 1024 || !mp_is_utf8($rel)) {
        throw new MpError(400, 'invalid_path', 'That path is not valid.');
    }
    $parts = explode('/', $rel);
    if (count($parts) > MP_MAX_DEPTH) {
        throw new MpError(400, 'invalid_path', 'That path is too deep.');
    }
    foreach ($parts as $p) {
        if ($p === '' || $p[0] === '.' || strlen($p) > 255 || preg_match('/[\x00-\x1F\x7F:*?"<>|]/', $p)) {
            throw new MpError(400, 'invalid_path', 'That path is not valid.');
        }
    }
    return implode('/', $parts);
}

function mp_inside(string $abs): bool
{
    return $abs === Mp::$root || strncmp($abs, Mp::$root . DIRECTORY_SEPARATOR, strlen(Mp::$root) + 1) === 0;
}

/** Resolves a relative path to an absolute one that is guaranteed to be inside the storage root. */
function mp_abs(string $rel, bool $mustExist = true): string
{
    $rel = mp_rel($rel);
    $full = $rel === '' ? Mp::$root : Mp::$root . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel);
    $real = realpath($full);
    if ($real === false) {
        if ($mustExist) {
            throw new MpError(404, 'not_found', 'That item no longer exists.');
        }
        $parent = realpath(dirname($full));
        if ($parent === false || !mp_inside($parent)) {
            throw new MpError(400, 'invalid_path', 'That path is not valid.');
        }
        return $parent . DIRECTORY_SEPARATOR . basename($full);
    }
    if (!mp_inside($real)) {
        throw new MpError(400, 'invalid_path', 'That path is not valid.');
    }
    return $real;
}

function mp_relpath(string $abs): string
{
    if ($abs === Mp::$root) {
        return '';
    }
    return str_replace(DIRECTORY_SEPARATOR, '/', substr($abs, strlen(Mp::$root) + 1));
}

function mp_parent_rel(string $rel): string
{
    $pos = strrpos($rel, '/');
    return $pos === false ? '' : substr($rel, 0, $pos);
}

function mp_url(string $rel): string
{
    return Mp::$baseUrl . '/' . implode('/', array_map('rawurlencode', explode('/', $rel)));
}

/* ---- names ---- */

/** Cleans a base name (no extension). Dots are removed on purpose to defeat double-extension tricks. */
function mp_clean_base(string $name): string
{
    if (!mp_is_utf8($name)) {
        $name = (string) preg_replace('/[^\x20-\x7E]/', '', $name);
    }
    $s = (string) preg_replace('/[^\p{L}\p{N}_\- ()]+/u', '-', $name);
    $s = (string) preg_replace('/\s+/u', ' ', $s);
    $s = (string) preg_replace('/-{2,}/', '-', $s);
    $s = trim($s, " -_");
    $s = trim(mp_substr($s, 100), " -_");
    return $s === '' ? 'file' : $s;
}

/** @return array{0:string,1:string} [clean base, lowercase extension] */
function mp_split_name(string $raw): array
{
    $raw = basename(str_replace('\\', '/', $raw));
    if (!mp_is_utf8($raw)) {
        $raw = (string) preg_replace('/[^\x20-\x7E]/', '', $raw);
    }
    $ext = strtolower((string) pathinfo($raw, PATHINFO_EXTENSION));
    $base = (string) pathinfo($raw, PATHINFO_FILENAME);
    return [mp_clean_base($base), $ext];
}

/* ---- file info ---- */

function mp_file_info(string $abs): array
{
    $rel = mp_relpath($abs);
    $name = basename($abs);
    $ext = strtolower((string) pathinfo($name, PATHINFO_EXTENSION));
    $types = mp_types();
    $t = $types[$ext] ?? ['other', 'application/octet-stream', []];
    return [
        'name'     => $name,
        'path'     => $rel,
        'folder'   => mp_parent_rel($rel),
        'url'      => mp_url($rel),
        'size'     => (int) @filesize($abs),
        'modified' => (int) @filemtime($abs),
        'ext'      => $ext,
        'type'     => $t[0],
        'mime'     => $t[1],
    ];
}

function mp_folder_info(string $abs): array
{
    $rel = mp_relpath($abs);
    $count = 0;
    try {
        foreach (new FilesystemIterator($abs, FilesystemIterator::SKIP_DOTS) as $e) {
            if ($e->getFilename()[0] !== '.' && !$e->isLink()) {
                $count++;
            }
        }
    } catch (Throwable $e) {
        $count = 0;
    }
    return [
        'name'     => basename($abs),
        'path'     => $rel,
        'folder'   => mp_parent_rel($rel),
        'modified' => (int) @filemtime($abs),
        'items'    => $count,
    ];
}

function mp_sort_by_name(array &$list): void
{
    usort($list, static function ($a, $b) {
        return strnatcasecmp($a['name'], $b['name']);
    });
}

function mp_known_file(SplFileInfo $e): bool
{
    return $e->isFile() && isset(mp_types()[strtolower((string) pathinfo($e->getFilename(), PATHINFO_EXTENSION))]);
}

/* ------------------------------------------------------------------ */
/*  Actions                                                            */
/* ------------------------------------------------------------------ */

function mp_ini_bytes(string $v): int
{
    $v = trim($v);
    if ($v === '') {
        return 0;
    }
    $n = (float) $v;
    switch (strtolower(substr($v, -1))) {
        case 'g':
            $n *= 1024;
            // no break
        case 'm':
            $n *= 1024;
            // no break
        case 'k':
            $n *= 1024;
    }
    return (int) $n;
}

function mp_effective_limit(): int
{
    $limits = [MP_MAX_FILE_BYTES];
    foreach (['upload_max_filesize', 'post_max_size'] as $key) {
        $b = mp_ini_bytes((string) ini_get($key));
        if ($b > 0) {
            $limits[] = $b;
        }
    }
    return min($limits);
}

function mp_act_init(array $in): array
{
    $types = [];
    foreach (mp_types() as $ext => $t) {
        $types[$ext] = [$t[0], $t[1]];
    }
    return [
        'csrf'        => Mp::$csrf,
        'maxFileSize' => mp_effective_limit(),
        'maxUploads'  => MP_MAX_UPLOADS,
        'maxDepth'    => MP_MAX_DEPTH,
        'types'       => $types,
    ];
}

function mp_act_list(array $in): array
{
    $rel = mp_rel(mp_str($in, 'path'));
    $dir = mp_abs($rel);
    if (!is_dir($dir)) {
        throw new MpError(404, 'not_found', 'That folder no longer exists.');
    }
    $folders = [];
    $files = [];
    foreach (new DirectoryIterator($dir) as $e) {
        if ($e->isDot()) {
            continue;
        }
        $n = $e->getFilename();
        if ($n === '' || $n[0] === '.' || $e->isLink()) {
            continue;
        }
        if ($e->isDir()) {
            $folders[] = mp_folder_info($e->getPathname());
        } elseif (mp_known_file($e)) {
            $files[] = mp_file_info($e->getPathname());
        }
    }
    mp_sort_by_name($folders);
    mp_sort_by_name($files);
    return ['path' => $rel, 'folders' => $folders, 'files' => $files];
}

function mp_tree_nodes(string $abs, int $depth, int &$count): array
{
    $nodes = [];
    try {
        $it = new DirectoryIterator($abs);
    } catch (Throwable $e) {
        return [];
    }
    $dirs = [];
    foreach ($it as $e) {
        if ($e->isDot() || $e->isLink() || !$e->isDir()) {
            continue;
        }
        $n = $e->getFilename();
        if ($n === '' || $n[0] === '.') {
            continue;
        }
        $dirs[] = ['name' => $n, 'abs' => $e->getPathname()];
    }
    mp_sort_by_name($dirs);
    foreach ($dirs as $d) {
        if ($count >= MP_MAX_TREE_NODES) {
            break;
        }
        $count++;
        $nodes[] = [
            'name'     => $d['name'],
            'path'     => mp_relpath($d['abs']),
            'children' => $depth < MP_MAX_DEPTH ? mp_tree_nodes($d['abs'], $depth + 1, $count) : [],
        ];
    }
    return $nodes;
}

function mp_act_tree(array $in): array
{
    $count = 0;
    return ['children' => mp_tree_nodes(Mp::$root, 1, $count), 'truncated' => $count >= MP_MAX_TREE_NODES];
}

function mp_act_search(array $in): array
{
    $q = trim(mp_str($in, 'q'));
    $rel = mp_rel(mp_str($in, 'path'));
    $dir = mp_abs($rel);
    if (!is_dir($dir)) {
        throw new MpError(404, 'not_found', 'That folder no longer exists.');
    }
    if (mp_len($q) > 100) {
        throw new MpError(400, 'bad_request', 'The search text is too long.');
    }
    $out = ['path' => $rel, 'query' => $q, 'folders' => [], 'files' => [], 'truncated' => false];
    if ($q === '') {
        return $out;
    }
    $dirIt = new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS);
    $filter = new RecursiveCallbackFilterIterator($dirIt, static function ($cur) {
        $n = $cur->getFilename();
        return $n !== '' && $n[0] !== '.' && !$cur->isLink();
    });
    $rii = new RecursiveIteratorIterator($filter, RecursiveIteratorIterator::SELF_FIRST);
    $rii->setMaxDepth(MP_MAX_DEPTH);

    $visited = 0;
    foreach ($rii as $e) {
        if (++$visited > 20000 || count($out['files']) + count($out['folders']) >= MP_MAX_RESULTS) {
            $out['truncated'] = true;
            break;
        }
        $name = $e->getFilename();
        if (!mp_contains($name, $q)) {
            continue;
        }
        if ($e->isDir()) {
            $out['folders'][] = mp_folder_info($e->getPathname());
        } elseif (mp_known_file($e)) {
            $out['files'][] = mp_file_info($e->getPathname());
        }
    }
    mp_sort_by_name($out['folders']);
    mp_sort_by_name($out['files']);
    return $out;
}

/* ---- upload ---- */

function mp_normalize_files($f): array
{
    if (!is_array($f) || !isset($f['name'])) {
        return [];
    }
    if (!is_array($f['name'])) {
        return [$f];
    }
    $out = [];
    foreach (array_keys($f['name']) as $i) {
        $out[] = [
            'name'     => $f['name'][$i],
            'type'     => $f['type'][$i] ?? '',
            'tmp_name' => $f['tmp_name'][$i] ?? '',
            'error'    => $f['error'][$i] ?? UPLOAD_ERR_NO_FILE,
            'size'     => $f['size'][$i] ?? 0,
        ];
    }
    return $out;
}

function mp_upload_error(int $code): MpError
{
    switch ($code) {
        case UPLOAD_ERR_INI_SIZE:
        case UPLOAD_ERR_FORM_SIZE:
            return new MpError(413, 'file_too_large', 'The file is larger than the server allows.');
        case UPLOAD_ERR_PARTIAL:
            return new MpError(400, 'partial_upload', 'The upload was interrupted. Please try again.');
        case UPLOAD_ERR_NO_FILE:
            return new MpError(400, 'no_file', 'No file was received.');
        default:
            return new MpError(500, 'upload_failed', 'The server could not store the file.');
    }
}

function mp_format_bytes(int $b): string
{
    return $b >= 1048576 ? round($b / 1048576, 1) . ' MB' : max(1, (int) round($b / 1024)) . ' KB';
}

function mp_store_upload(array $f, string $dirAbs): array
{
    $err = (int) ($f['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($err !== UPLOAD_ERR_OK) {
        throw mp_upload_error($err);
    }
    $tmp = (string) ($f['tmp_name'] ?? '');
    if ($tmp === '' || !is_uploaded_file($tmp)) {
        throw new MpError(400, 'invalid_upload', 'The upload could not be verified.');
    }
    $size = (int) filesize($tmp);
    if ($size <= 0) {
        throw new MpError(400, 'empty_file', 'The file is empty.');
    }
    $limit = mp_effective_limit();
    if ($size > $limit) {
        throw new MpError(413, 'file_too_large', 'The file is larger than ' . mp_format_bytes($limit) . '.');
    }

    [$base, $ext] = mp_split_name((string) ($f['name'] ?? ''));
    $types = mp_types();
    if ($ext === '' || !isset($types[$ext])) {
        throw new MpError(415, 'type_not_allowed', $ext === '' ? 'The file has no extension.' : "Files of type .$ext are not allowed.");
    }
    [$kind, , $mimes] = $types[$ext];

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = (string) $finfo->file($tmp);
    if (!in_array($mime, $mimes, true)) {
        throw new MpError(415, 'mime_mismatch', "The file content does not match its .$ext extension.");
    }

    $width = null;
    $height = null;
    if ($kind === 'image') {
        if (in_array($ext, ['jpg', 'jpeg', 'png', 'gif', 'webp'], true)) {
            $dim = @getimagesize($tmp);
            if (!$dim) {
                throw new MpError(415, 'invalid_image', 'The image could not be read. It may be corrupt.');
            }
            [$width, $height] = $dim;
            if ($width * $height > MP_MAX_PIXELS) {
                throw new MpError(413, 'image_too_large', 'The image dimensions are too large.');
            }
        }
        $head = (string) file_get_contents($tmp, false, null, 0, min($size, 1048576));
        if (preg_match('/<\?(php|=)/i', $head)) {
            throw new MpError(415, 'unsafe_content', 'The file contains code and was rejected.');
        }
    } elseif (in_array($ext, ['docx', 'xlsx', 'pptx', 'zip'], true)) {
        if ((string) file_get_contents($tmp, false, null, 0, 2) !== 'PK') {
            throw new MpError(415, 'mime_mismatch', "The file content does not match its .$ext extension.");
        }
    }

    // Reserve a unique name atomically.
    $target = null;
    for ($i = 0; $i < 1000; $i++) {
        $candidate = $dirAbs . DIRECTORY_SEPARATOR . $base . ($i ? '-' . $i : '') . '.' . $ext;
        $h = @fopen($candidate, 'xb');
        if ($h) {
            fclose($h);
            $target = $candidate;
            break;
        }
    }
    if ($target === null) {
        throw new MpError(409, 'exists', 'Could not find a free file name.');
    }
    if (!@move_uploaded_file($tmp, $target)) {
        @unlink($target);
        throw new MpError(500, 'upload_failed', 'The server could not store the file.');
    }
    @chmod($target, 0644);

    $info = mp_file_info($target);
    if ($width !== null) {
        $info['width'] = (int) $width;
        $info['height'] = (int) $height;
    }
    return $info;
}

function mp_act_upload(array $in): array
{
    if (!$_FILES && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
        throw new MpError(413, 'file_too_large', 'The upload is larger than the server allows (' . mp_format_bytes(mp_effective_limit()) . ').');
    }
    $rel = mp_rel(mp_str($in, 'folder', mp_str($in, 'path')));
    $dir = mp_abs($rel);
    if (!is_dir($dir)) {
        throw new MpError(404, 'not_found', 'The destination folder no longer exists.');
    }
    $list = mp_normalize_files($_FILES['files'] ?? ($_FILES['file'] ?? null));
    if (!$list) {
        throw new MpError(400, 'no_file', 'No file was received.');
    }
    if (count($list) > MP_MAX_UPLOADS) {
        throw new MpError(400, 'too_many', 'Too many files in one request.');
    }
    $ok = [];
    $bad = [];
    $first = null;
    foreach ($list as $f) {
        try {
            $ok[] = mp_store_upload($f, $dir);
        } catch (MpError $e) {
            $first = $first ?? $e;
            $bad[] = ['name' => (string) ($f['name'] ?? ''), 'code' => $e->errorCode, 'message' => $e->getMessage()];
        }
    }
    if (!$ok && $first) {
        throw $first;
    }
    return ['uploaded' => $ok, 'failed' => $bad];
}

/* ---- folders & renaming ---- */

function mp_act_create_folder(array $in): array
{
    $parentRel = mp_rel(mp_str($in, 'path'));
    $parent = mp_abs($parentRel);
    if (!is_dir($parent)) {
        throw new MpError(404, 'not_found', 'The parent folder no longer exists.');
    }
    if ($parentRel !== '' && count(explode('/', $parentRel)) >= MP_MAX_DEPTH - 1) {
        throw new MpError(400, 'too_deep', 'Folders cannot be nested any deeper.');
    }
    $name = trim(mp_str($in, 'name'));
    if ($name === '') {
        throw new MpError(400, 'bad_request', 'Enter a folder name.');
    }
    $clean = mp_clean_base($name);
    $target = $parent . DIRECTORY_SEPARATOR . $clean;
    if (file_exists($target)) {
        throw new MpError(409, 'exists', 'An item with that name already exists.');
    }
    if (!@mkdir($target, 0755)) {
        throw new MpError(500, 'create_failed', 'The folder could not be created.');
    }
    return ['item' => mp_folder_info($target)];
}

function mp_act_rename_file(array $in): array
{
    $abs = mp_abs(mp_str($in, 'path'));
    if (!is_file($abs)) {
        throw new MpError(404, 'not_found', 'That file no longer exists.');
    }
    $ext = strtolower((string) pathinfo($abs, PATHINFO_EXTENSION));
    $name = trim(mp_str($in, 'name'));
    if ($name === '') {
        throw new MpError(400, 'bad_request', 'Enter a file name.');
    }
    $suffix = '.' . $ext;
    if ($ext !== '' && strtolower(substr($name, -strlen($suffix))) === $suffix) {
        $name = substr($name, 0, -strlen($suffix));
    }
    $target = dirname($abs) . DIRECTORY_SEPARATOR . mp_clean_base($name) . $suffix;
    if ($target !== $abs) {
        if (file_exists($target) && realpath($target) !== realpath($abs)) {
            throw new MpError(409, 'exists', 'An item with that name already exists.');
        }
        if (!@rename($abs, $target)) {
            throw new MpError(500, 'rename_failed', 'The file could not be renamed.');
        }
    }
    return ['item' => mp_file_info($target)];
}

function mp_act_rename_folder(array $in): array
{
    $rel = mp_rel(mp_str($in, 'path'));
    if ($rel === '') {
        throw new MpError(400, 'invalid_path', 'The root folder cannot be renamed.');
    }
    $abs = mp_abs($rel);
    if (!is_dir($abs)) {
        throw new MpError(404, 'not_found', 'That folder no longer exists.');
    }
    $name = trim(mp_str($in, 'name'));
    if ($name === '') {
        throw new MpError(400, 'bad_request', 'Enter a folder name.');
    }
    $target = dirname($abs) . DIRECTORY_SEPARATOR . mp_clean_base($name);
    if ($target !== $abs) {
        if (file_exists($target) && realpath($target) !== realpath($abs)) {
            throw new MpError(409, 'exists', 'An item with that name already exists.');
        }
        if (!@rename($abs, $target)) {
            throw new MpError(500, 'rename_failed', 'The folder could not be renamed.');
        }
    }
    return ['item' => mp_folder_info($target)];
}

/* ---- delete ---- */

function mp_rrmdir(string $dir): void
{
    $it = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS),
        RecursiveIteratorIterator::CHILD_FIRST
    );
    foreach ($it as $p) {
        if ($p->isLink() || $p->isFile()) {
            @unlink($p->getPathname());
        } else {
            @rmdir($p->getPathname());
        }
    }
    if (!@rmdir($dir)) {
        throw new MpError(500, 'delete_failed', 'The folder could not be deleted.');
    }
}

function mp_act_delete_file(array $in): array
{
    $deleted = [];
    $failed = [];
    $first = null;
    foreach (mp_paths($in) as $p) {
        try {
            $abs = mp_abs($p);
            if (!is_file($abs)) {
                throw new MpError(404, 'not_found', 'That file no longer exists.');
            }
            if (!@unlink($abs)) {
                throw new MpError(500, 'delete_failed', 'The file could not be deleted.');
            }
            $deleted[] = mp_rel($p);
        } catch (MpError $e) {
            $first = $first ?? $e;
            $failed[] = ['path' => $p, 'code' => $e->errorCode, 'message' => $e->getMessage()];
        }
    }
    if (!$deleted && $first) {
        throw $first;
    }
    return ['deleted' => $deleted, 'failed' => $failed];
}

function mp_act_delete_folder(array $in): array
{
    $rel = mp_rel(mp_str($in, 'path'));
    if ($rel === '') {
        throw new MpError(400, 'invalid_path', 'The root folder cannot be deleted.');
    }
    $abs = mp_abs($rel);
    if (!is_dir($abs)) {
        throw new MpError(404, 'not_found', 'That folder no longer exists.');
    }
    $recursive = !empty($in['recursive']) && $in['recursive'] !== 'false' && $in['recursive'] !== '0';
    if ($recursive) {
        mp_rrmdir($abs);
    } else {
        $empty = true;
        foreach (new FilesystemIterator($abs, FilesystemIterator::SKIP_DOTS) as $_) {
            $empty = false;
            break;
        }
        if (!$empty) {
            throw new MpError(409, 'not_empty', 'The folder is not empty.');
        }
        if (!@rmdir($abs)) {
            throw new MpError(500, 'delete_failed', 'The folder could not be deleted.');
        }
    }
    return ['deleted' => $rel];
}

/* ---- move ---- */

function mp_act_move(array $in): array
{
    $destRel = mp_rel(mp_str($in, 'destination'));
    $destAbs = mp_abs($destRel);
    if (!is_dir($destAbs)) {
        throw new MpError(404, 'not_found', 'The destination folder no longer exists.');
    }
    $moved = [];
    $failed = [];
    $first = null;
    foreach (mp_paths($in) as $p) {
        try {
            $src = mp_abs($p);
            if (!is_file($src)) {
                throw new MpError(404, 'not_found', 'That file no longer exists.');
            }
            if (dirname($src) === $destAbs) {
                throw new MpError(409, 'same_folder', 'The file is already in that folder.');
            }
            $target = $destAbs . DIRECTORY_SEPARATOR . basename($src);
            if (file_exists($target)) {
                throw new MpError(409, 'exists', 'A file named “' . basename($src) . '” already exists there.');
            }
            if (!@rename($src, $target)) {
                throw new MpError(500, 'move_failed', 'The file could not be moved.');
            }
            $info = mp_file_info($target);
            $info['from'] = mp_rel($p);
            $moved[] = $info;
        } catch (MpError $e) {
            $first = $first ?? $e;
            $failed[] = ['path' => is_string($p) ? $p : '', 'code' => $e->errorCode, 'message' => $e->getMessage()];
        }
    }
    if (!$moved && $first) {
        throw $first;
    }
    return ['moved' => $moved, 'failed' => $failed];
}

/* ------------------------------------------------------------------ */
/*  Dispatch                                                           */
/* ------------------------------------------------------------------ */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');

$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($method === 'OPTIONS') {
    header('Allow: GET, POST, PATCH, DELETE, OPTIONS');
    http_response_code(204);
    exit;
}
if ($method === 'POST' && !empty($_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE'])) {
    $override = strtoupper((string) $_SERVER['HTTP_X_HTTP_METHOD_OVERRIDE']);
    if ($override === 'PATCH' || $override === 'DELETE') {
        $method = $override;
    }
}

$routes = [
    'init'          => ['GET',    'mp_act_init'],
    'list'          => ['GET',    'mp_act_list'],
    'tree'          => ['GET',    'mp_act_tree'],
    'search'        => ['GET',    'mp_act_search'],
    'upload'        => ['POST',   'mp_act_upload'],
    'create_folder' => ['POST',   'mp_act_create_folder'],
    'rename_file'   => ['PATCH',  'mp_act_rename_file'],
    'rename_folder' => ['PATCH',  'mp_act_rename_folder'],
    'move'          => ['PATCH',  'mp_act_move'],
    'delete_file'   => ['DELETE', 'mp_act_delete_file'],
    'delete_folder' => ['DELETE', 'mp_act_delete_folder'],
];

$action = isset($_GET['action']) && is_string($_GET['action']) ? $_GET['action'] : '';
if (!isset($routes[$action])) {
    throw new MpError(404, 'unknown_action', 'Unknown action.');
}
[$expected, $handler] = $routes[$action];
if ($method !== $expected) {
    header('Allow: ' . $expected);
    throw new MpError(405, 'method_not_allowed', "This action requires $expected.");
}

mp_assert_same_origin();

if (!mp_authorize($action)) {
    throw new MpError(403, 'forbidden', 'You do not have access to the media library.');
}

Mp::$csrf = mp_csrf_token();
if ($method !== 'GET') {
    $sent = (string) ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
    if ($sent === '' || !hash_equals(Mp::$csrf, $sent)) {
        throw new MpError(403, 'csrf', 'Your session expired. Please try again.');
    }
}

mp_boot();
mp_send(200, ['ok' => true, 'data' => $handler(mp_input())]);
