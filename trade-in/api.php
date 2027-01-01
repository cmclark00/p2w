<?php
/**
 * Play2Win Trade-In Calculator - server API for play2wingames.com/trade-in/
 *
 * Same job as the shop PC's server.ps1: stores settings + hardware prices,
 * and proxies PriceCharting so the API token never reaches a browser.
 * Adds staff/manager logins because this copy is on the public internet.
 *
 * Everything private (PriceCharting token, password hashes, settings,
 * prices, cache) lives OUTSIDE the website folder in
 *   <home>/p2w-trade-in-data/
 * so it is never in the (public) repo and the FTP deploy's --delete can't
 * touch it. Override with the P2W_TRADEIN_DATA environment variable.
 *
 * Routes (api.php?route=...):
 *   GET  status                  who is logged in, is setup needed
 *   POST setup                   one-time: setup code + passwords (+ token)
 *   POST login / logout
 *   GET  settings | hardware     any logged-in user
 *   GET  sealed/market           daily TCGplayer sealed Pokémon snapshot (staff)
 *   PUT  settings | hardware     manager
 *   PUT  token | passwords       manager
 *   GET  pc/product (id|upc|q), pc/products (q)   any logged-in user
 *   POST trades / GET trades (q, from, to) completed-trade log, any logged-in user
 *   PUT  trades                  manager: correct a logged trade (kept: who/when/why + what it was before)
 *   GET  history (of=settings|hardware)  manager: saved versions, newest first
 *   GET  pc/sales (id)           saved PriceCharting sales only (floor pricing)
 *   GET/POST ebay/sales-cache    shared sold-search data by product, query and condition (floor pricing)
 *   GET/POST ebay/item-cache     shared single-sale originals by listing, date and price
 *   GET  floor/ai-usage          manager: uncached OpenAI request count for the current UTC day
 *   POST floor/history (staff) / GET floor/history (manager)   floor price decisions
 *   GET  floor-sessions (id)     saved floor-pricing sessions: list, or one session with its items
 *   PUT  floor-sessions          save (create or update) a named session; 409 if someone saved it since baseUpdated
 *   DELETE floor-sessions (id)   delete a saved session
 *   GET  amazon/catalog (upc|q|asin)   Amazon catalog candidates for identity verification
 *   GET  amazon/offers (asin|upc, cond) Amazon's lowest offers for a verified catalog item
 *   POST amazon/offers-batch     up to 20 independent ASIN/condition offer checks
 *   PUT  amazon / GET amazon/test  manager: save / check the Amazon SP-API keys
 */

declare(strict_types=1);

// SHA-256 of the one-time setup code (dashes removed, uppercase). Only a hash
// lives here - the code itself was given to the shop owner. Useless once setup is done.
const SETUP_CODE_SHA256 = 'a3257f6bb85bfe885a89176d77c207ef600aecbaa6bf269e973daf2b3bad4cd3';

const COOKIE_NAME = 'p2w_tradein';
const SESSION_DAYS = 30;
const MIN_PASSWORD_LENGTH = 8;
const MAX_LOGIN_FAILS = 20;         // per IP (the whole shop shares one IP, so not too few) ...
const LOGIN_WINDOW_SECONDS = 900;   // ... per 15 minutes
const PC_MIN_GAP_SECONDS = 1.1;     // PriceCharting allows 1 call/second
const PC_CACHE_SECONDS = 43200;     // successful catalog lookups, 12 hours
const SALES_EMPTY_SECONDS = 1800;  // confirmed empty tables, 30 minutes
const SALES_BACKUP_SECONDS = 30*86400;
const SALES_CACHE_SECONDS = 86400; // recent sales, 24 hours
const MAX_FLOOR_SESSIONS = 300;     // oldest saved floor-pricing sessions drop off past this
const HISTORY_KEEP = 50;            // saved versions of settings / hardware prices kept for "Change history"
const LOG_MAX = 100;                // trade-log results without a date range ...
const LOG_MAX_RANGE = 2000;         // ... and with one (end-of-day totals, export)
const AMZ_MARKETPLACE = 'ATVPDKIKX0DER'; // amazon.com
const AMZ_CACHE_SECONDS = 21600;    // a game's Amazon offers are re-read at most every 6 hours

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

/* ------------------------------------------------------------------ responses */

function respond(int $status, $data): void {
  http_response_code($status);
  echo json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
  exit;
}

function respond_raw(int $status, string $json): void {
  http_response_code($status);
  echo $json;
  exit;
}

function fail(int $status, string $message): void {
  respond($status, ['status' => 'error', 'error-message' => $message]);
}

/* ------------------------------------------------------------------ storage */

function data_dir(): string {
  static $dir = null;
  if ($dir !== null) return $dir;
  $dir = getenv('P2W_TRADEIN_DATA') ?: '';
  if ($dir === '') {
    $docroot = rtrim((string)($_SERVER['DOCUMENT_ROOT'] ?? ''), '/\\');
    if ($docroot === '') fail(500, 'Cannot find the website folder on the server.');
    $dir = dirname($docroot) . '/p2w-trade-in-data';
  }
  if (!is_dir($dir) && !@mkdir($dir, 0700, true)) {
    fail(500, 'Cannot create the private data folder next to the website. Check the hosting account permissions.');
  }
  return $dir;
}

function data_path(string $name): string {
  return data_dir() . '/' . $name;
}

function read_json(string $name) {
  $path = data_path($name);
  if (!is_file($path)) return null;
  return json_decode((string)file_get_contents($path), true);
}

// Writes via a temp file + rename so a crash can't leave half a file; keeps a .bak of the previous version.
function write_atomic(string $name, string $content): void {
  $path = data_path($name);
  $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
  if (file_put_contents($tmp, $content, LOCK_EX) === false) fail(500, 'Could not save on the server.');
  @chmod($tmp, 0600);
  if (is_file($path)) @copy($path, $path . '.bak');
  if (!@rename($tmp, $path)) {
    @unlink($tmp);
    fail(500, 'Could not save on the server.');
  }
}

function config(): ?array {
  static $cfg = false;
  if ($cfg === false) {
    $cfg = read_json('config.json');
    if (!is_array($cfg)) $cfg = null;
  }
  return $cfg;
}

function floor_ai_enabled(?array $cfg): bool {
  // Existing installations with a key were already enabled before the toggle.
  return !empty($cfg['floorAiKey']) && ($cfg['floorAiEnabled'] ?? true) === true;
}

function save_config(array $cfg): void {
  write_atomic('config.json', json_encode($cfg, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
}

/* ------------------------------------------------------------------ request helpers */

function json_body(): array {
  $data = json_decode((string)file_get_contents('php://input'), true);
  if (!is_array($data)) fail(400, 'Expected a JSON request body.');
  return $data;
}

function client_ip(): string {
  return (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

function is_https(): bool {
  return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https'
    || strtolower((string)($_SERVER['HTTP_X_FORWARDED_SSL'] ?? '')) === 'on';
}

// First $n characters of UTF-8 text (no mbstring needed).
function cut_text(string $s, int $n): string {
  return preg_match('/^.{0,' . $n . '}/us', $s, $m) ? $m[0] : '';
}

function b64url(string $s): string {
  return rtrim(strtr(base64_encode($s), '+/', '-_'), '=');
}

function b64url_decode(string $s): string {
  return (string)base64_decode(strtr($s, '-_', '+/'));
}

/* ------------------------------------------------------------------ auth */

// Login cookie = payload.signature, HMAC-signed with a secret made at setup.
// Changing passwords bumps sessionVersion, which logs out every device.
function set_login_cookie(string $role, array $cfg): void {
  $expires = time() + SESSION_DAYS * 86400;
  $payload = b64url((string)json_encode(['r' => $role, 'e' => $expires, 'v' => $cfg['sessionVersion']]));
  $value = $payload . '.' . hash_hmac('sha256', $payload, $cfg['secret']);
  setcookie(COOKIE_NAME, $value, cookie_options($expires));
}

function clear_login_cookie(): void {
  setcookie(COOKIE_NAME, '', cookie_options(time() - 3600));
}

function cookie_options(int $expires): array {
  $path = rtrim(str_replace('\\', '/', dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/'))), '/') . '/';
  return ['expires' => $expires, 'path' => $path, 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict'];
}

function current_role(): ?string {
  $cfg = config();
  $cookie = (string)($_COOKIE[COOKIE_NAME] ?? '');
  if (!$cfg || strpos($cookie, '.') === false) return null;
  [$payload, $sig] = explode('.', $cookie, 2);
  if (!hash_equals(hash_hmac('sha256', $payload, $cfg['secret']), $sig)) return null;
  $data = json_decode(b64url_decode($payload), true);
  if (!is_array($data) || ($data['e'] ?? 0) < time() || ($data['v'] ?? null) !== $cfg['sessionVersion']) return null;
  return in_array($data['r'] ?? '', ['staff', 'manager'], true) ? $data['r'] : null;
}

function require_role(string $needed): void {
  if (!config()) fail(409, 'The calculator has not been set up yet.');
  $role = current_role();
  if ($role === null) fail(401, 'Please log in.');
  if ($needed === 'manager' && $role !== 'manager') fail(403, 'Only a manager can change this.');
}

function check_password_rules(string $staff, string $manager): void {
  if (strlen($staff) < MIN_PASSWORD_LENGTH || strlen($manager) < MIN_PASSWORD_LENGTH) {
    fail(400, 'Passwords must be at least ' . MIN_PASSWORD_LENGTH . ' characters.');
  }
  if ($staff === $manager) fail(400, 'The staff and manager passwords must be different.');
}

// Simple per-IP brute-force limit for login and setup attempts.
function login_attempts(callable $update): array {
  $fh = fopen(data_path('login-attempts.json'), 'c+');
  flock($fh, LOCK_EX);
  $all = json_decode((string)stream_get_contents($fh), true);
  if (!is_array($all)) $all = [];
  $cutoff = time() - LOGIN_WINDOW_SECONDS;
  foreach ($all as $ip => $times) {
    $all[$ip] = array_values(array_filter((array)$times, function ($t) use ($cutoff) { return $t > $cutoff; }));
    if (!$all[$ip]) unset($all[$ip]);
  }
  $all = $update($all);
  ftruncate($fh, 0);
  rewind($fh);
  fwrite($fh, (string)json_encode($all));
  flock($fh, LOCK_UN);
  fclose($fh);
  return $all;
}

function guard_login_rate(): void {
  $ip = client_ip();
  $all = login_attempts(function ($all) { return $all; });
  $fails = $all[$ip] ?? [];
  if (count($fails) >= MAX_LOGIN_FAILS) {
    // The oldest counted failure drops out of the window first; that's when another try is allowed.
    $mins = max(1, (int)ceil((min($fails) + LOGIN_WINDOW_SECONDS - time()) / 60));
    fail(429, "Too many wrong passwords from this location. Try again in $mins minute" . ($mins === 1 ? '' : 's') . '.');
  }
}

function record_login(bool $ok): void {
  $ip = client_ip();
  login_attempts(function ($all) use ($ip, $ok) {
    if ($ok) unset($all[$ip]);
    else $all[$ip][] = time();
    return $all;
  });
}

/* ------------------------------------------------------------------ PriceCharting */

function http_get(string $url, bool $follow = false, int $timeout = 20): array {
  if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => $timeout,
      CURLOPT_CONNECTTIMEOUT => min(10, $timeout),
      CURLOPT_USERAGENT => 'P2W-TradeIn/1.0',
      CURLOPT_FOLLOWLOCATION => $follow,
      CURLOPT_MAXREDIRS => 3,
    ]);
    $body = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    return [$status, $body === false ? '' : (string)$body, $error];
  }
  $ctx = stream_context_create(['http' => ['timeout' => $timeout, 'ignore_errors' => true, 'follow_location' => $follow ? 1 : 0, 'header' => "User-Agent: P2W-TradeIn/1.0\r\n"]]);
  $body = @file_get_contents($url, false, $ctx);
  $status = 0;
  foreach ($http_response_header ?? [] as $h) {
    if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) $status = (int)$m[1];
  }
  return [$status, $body === false ? '' : (string)$body, $body === false ? 'request failed' : ''];
}

// Any HTTP request with headers (Amazon's token exchange is a form POST). Returns [status, body, error, responseHeaders].
function http_send(string $method, string $url, array $headers = [], ?string $body = null): array {
  $responseHeaders = [];
  if (function_exists('curl_init')) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => 20,
      CURLOPT_CONNECTTIMEOUT => 10,
      CURLOPT_CUSTOMREQUEST => $method,
      CURLOPT_HTTPHEADER => $headers,
      CURLOPT_USERAGENT => 'P2W-TradeIn/1.0 (Language=PHP)',
      CURLOPT_HEADERFUNCTION => static function ($ch, string $line) use (&$responseHeaders): int {
        if (preg_match('#^HTTP/#i', $line)) $responseHeaders = [];
        elseif (strpos($line, ':') !== false) {
          [$key, $value] = explode(':', $line, 2);
          $responseHeaders[strtolower(trim($key))] = trim($value);
        }
        return strlen($line);
      },
    ]);
    if ($body !== null) curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    $out = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $error = curl_error($ch);
    curl_close($ch);
    return [$status, $out === false ? '' : (string)$out, $error, $responseHeaders];
  }
  $ctx = stream_context_create(['http' => [
    'method' => $method, 'timeout' => 20, 'ignore_errors' => true,
    'header' => implode("\r\n", array_merge($headers, ['User-Agent: P2W-TradeIn/1.0 (Language=PHP)'])),
    'content' => $body ?? '',
  ]]);
  $out = @file_get_contents($url, false, $ctx);
  $status = 0;
  foreach ($http_response_header ?? [] as $h) {
    if (preg_match('#^HTTP/\S+\s+(\d{3})#', $h, $m)) { $status = (int)$m[1]; $responseHeaders = []; }
    elseif (strpos($h, ':') !== false) {
      [$key, $value] = explode(':', $h, 2);
      $responseHeaders[strtolower(trim($key))] = trim($value);
    }
  }
  return [$status, $out === false ? '' : (string)$out, $out === false ? 'request failed' : '', $responseHeaders];
}

require_once __DIR__.'/pc-guide.php';

function pc_connection_probe(string $endpoint,string $param,string $value): bool {
  return ($_GET['test']??'')==='1' && $endpoint==='products' && $param==='q' && $value==='super mario';
}

function pc_api_failure(int $status): ?string {
  // Upstream auth errors must not sign staff out of Play2Win.
  if ($status===401) return 'PriceCharting rejected API authentication (HTTP 401). Check the saved token and subscription.';
  if ($status===403) return 'PriceCharting denied this API request (HTTP 403). This alone does not confirm a bad token.';
  if ($status===429) return 'PriceCharting rate limit reached (HTTP 429). Wait before retrying.';
  return null;
}

function pricecharting(string $endpoint, string $param, string $value): void {
  $token = (string)(config()['token'] ?? '');
  if ($token === '') fail(400, 'No PriceCharting API token is set. A manager can add it on the Settings tab.');

  $probe=pc_connection_probe($endpoint,$param,$value);
  if ($probe) require_role('manager');
  if (!$probe && is_file(data_path('pc-guide-link.json'))) {
    $match=pc_guide_lookup(data_path('pc-guide.sqlite'),$endpoint,$param,$value);
    if ($match) {
      header('X-P2W-PC: guide');
      respond(200,$match);
    }
  }
  $cacheDir = data_path('cache');
  if (!is_dir($cacheDir)) @mkdir($cacheDir, 0700);
  $cacheFile = $cacheDir . '/' . sha1($endpoint . '|' . $param . '|' . strtolower($value)) . '.json';
  $fresh = function () use ($cacheFile,$probe) {
    if ($probe) return false;
    clearstatcache(true,$cacheFile);
    $age = time() - (int)@filemtime($cacheFile);
    if ($age < 0 || $age >= PC_CACHE_SECONDS) return false;
    header('X-P2W-PC: hit');
    return true;
  };
  if ($fresh()) respond_raw(200, (string)file_get_contents($cacheFile));

  // One call at a time, at least PC_MIN_GAP_SECONDS apart, across every staff device.
  $lock = fopen(data_path('pc-throttle.lock'), 'c+');
  flock($lock, LOCK_EX);
  if ($fresh()) { // another request fetched it while we waited
    flock($lock, LOCK_UN);
    respond_raw(200, (string)file_get_contents($cacheFile));
  }
  $wait = PC_MIN_GAP_SECONDS - (microtime(true) - (float)stream_get_contents($lock));
  if ($wait > 0) usleep((int)($wait * 1e6));
  $url = 'https://www.pricecharting.com/api/' . $endpoint . '?t=' . rawurlencode($token) . '&' . $param . '=' . rawurlencode($value);
  [$status, $body, $error] = http_get($url);
  header('X-P2W-PC: fetch');
  // Publish before releasing the throttle so a waiting register sees this result.
  if ($status === 200 && (json_decode($body,true)['status']??null)==='success') {
    $tmp=$cacheFile.'.tmp';
    if (@file_put_contents($tmp,$body)===strlen($body)) @rename($tmp,$cacheFile);
  }
  ftruncate($lock, 0);
  rewind($lock);
  fwrite($lock, (string)microtime(true));
  flock($lock, LOCK_UN);
  fclose($lock);

  if (mt_rand(1, 50) === 1) { // occasionally sweep old cache files
    foreach ((array)glob($cacheDir . '/*.json') as $f) {
      $ttl = preg_match('/^sales-v4-\d+\.json$/D',basename($f)) ? SALES_BACKUP_SECONDS : PC_CACHE_SECONDS;
      if (time() - (int)@filemtime($f) > $ttl) @unlink($f);
    }
  }

  if ($status === 0) fail(502, 'Could not reach PriceCharting: ' . $error);
  if ($failure=pc_api_failure($status)) fail(502,$failure);
  $trimmed = ltrim($body);
  if ($trimmed === '' || $trimmed[0] !== '{') fail(502, "PriceCharting returned HTTP $status.");
  respond_raw($status ?: 502, $body);
}

// Read the retailer destination attached to this product's GameStop comparison row.
// Unwrap known affiliate links locally; never follow arbitrary redirects or accept search URLs.
function pc_gamestop_url(string $html): ?string {
  // The pinned reference is pre-owned even while staff inspect CIB or New sales.
  if (preg_match('~<table\b[^>]*class\s*=\s*([\x22\x27])[^\x22\x27]*\bused-prices\b[^\x22\x27]*\1[^>]*>(.*?)</table>~is', $html, $used)) $html = $used[2];
  preg_match_all('~<tr\b[^>]*\bdata-source-name\s*=\s*([\x22\x27])GameStop\1[^>]*>(.*?)</tr>~is', $html, $rows);
  $urls = [];
  foreach ($rows[2] as $row) {
    preg_match_all('~<a\b[^>]*\shref\s*=\s*([\x22\x27])(.*?)\1~is', $row, $anchors);
    foreach ($anchors[2] as $href) {
      $url = html_entity_decode($href, ENT_QUOTES | ENT_HTML5, 'UTF-8');
      $parts = parse_url($url);
      if (!is_array($parts)) continue;
      if (strtolower($parts['host'] ?? '') === 'click.linksynergy.com') {
        parse_str($parts['query'] ?? '', $query);
        if (!is_string($query['murl'] ?? null)) continue;
        $parts = parse_url($query['murl']);
      }
      if (!is_array($parts) || !in_array(strtolower($parts['scheme'] ?? ''), ['http', 'https'], true)
          || !in_array(strtolower($parts['host'] ?? ''), ['gamestop.com', 'www.gamestop.com'], true)
          || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])) continue;
      $path = $parts['path'] ?? '';
      if (!preg_match('~^/(?:(?:[a-z0-9-]|%7c|\|)+/)*products/(?:[a-z0-9%-]+/)?(\d+)\.html$~i', $path, $product)) continue;
      // Product id is GameStop's identity; duplicate condition rows can use different slugs.
      $urls[$product[1]] = 'https://www.gamestop.com' . $path;
    }
  }
  return count($urls) === 1 ? array_values($urls)[0] : null;
}

function pc_catalog_barcodes(string $html): array {
  $codes = [];
  if (!preg_match('#<[^>]+id=["\']full_details["\'][^>]*>(.*?)</table>#si', $html, $section)) return [];
  preg_match_all('#<tr\b[^>]*>(.*?)</tr>#si', $section[1], $rows);
  foreach ($rows[1] as $row) {
    if (!preg_match('#<td\b[^>]*>\s*(?:UPC|EAN\s*/\s*GTIN|EAN|GTIN):\s*</td>\s*<td\b[^>]*>(.*?)</td>#si', $row, $m)) continue;
    foreach (preg_split('/[,\s]+/', trim(strip_tags($m[1]))) as $code) {
      if (preg_match('/^\d{8,14}$/', $code)) $codes[] = $code;
    }
  }
  return array_values(array_unique($codes));
}

// PriceCharting sometimes supplies the ASIN only in the product details.
// Read the labelled cell, never a related product or an ad.
function pc_catalog_asin(string $html): ?string {
  if (!preg_match('#<[^>]+id=["\']full_details["\'][^>]*>(.*?)</table>#si', $html, $section)) return null;
  preg_match_all('#<tr\b[^>]*>(.*?)</tr>#si', $section[1], $rows);
  $asins = [];
  foreach ($rows[1] as $row) {
    if (!preg_match('#<td\b[^>]*>\s*ASIN(?:\s*\(Amazon\))?:\s*</td>\s*<td\b[^>]*>(.*?)</td>#si', $row, $m)) continue;
    $value = trim(strip_tags($m[1]));
    if (preg_match('/^[A-Z0-9]{10}$/D', $value)) $asins[] = $value;
  }
  return count(array_unique($asins)) === 1 ? $asins[0] : null;
}

// Only the selected product's own details table can establish a factory
// pack-in. Never use seller text, cross-links or the sales page's ads.
function pc_disc_contents(string $html, string $id): ?array {
  if (!preg_match('/^\d{1,10}$/D', $id)
    || !preg_match('#<[^>]+id=["\']full_details["\'][^>]*>(.*?)</table>#si', $html, $details)) return null;
  preg_match_all('#<tr\b[^>]*>(.*?)</tr>#si', $details[1], $rows);
  $fields = [];
  foreach ($rows[1] as $row) {
    if (!preg_match('#<td\b[^>]*>\s*(PriceCharting ID|Notes|Disc Count):\s*</td>\s*<td\b[^>]*>(.*?)</td>#si', $row, $m)) continue;
    $key = strtolower($m[1]);
    if (isset($fields[$key])) return null;
    $fields[$key] = trim(preg_replace('/\s+/u', ' ', html_entity_decode(strip_tags($m[2]), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
  }
  if (($fields['pricecharting id'] ?? '') !== $id) return null;
  $count = strtolower($fields['disc count'] ?? '');
  $notes = $fields['notes'] ?? '';
  if ($count === '1 game disc' && preg_match('/^Both games on one disc(?:[.,]|$)/i', $notes))
    return ['id' => $id, 'pair' => true];
  if ($count === '2 game discs' && preg_match('/^Includes ([a-z0-9][a-z0-9 -]{1,60} [1-9]) Bonus Disc\.?$/iD', $notes, $game))
    return ['id' => $id, 'bonus' => $game[1]];
  return null;
}

// Floor pricing: use existing snapshots only. Current prices come from the licensed guide.
// Live sold evidence comes from CompSniper and the eBay helper.
function pc_sales_snapshot(string $file, int $now, bool $backup=false): ?array {
  clearstatcache(true,$file);
  $saved=@filemtime($file);
  if (!$saved || $saved>$now || $now-$saved>=($backup ? SALES_BACKUP_SECONDS : SALES_CACHE_SECONDS)) return null;
  $data=json_decode((string)@file_get_contents($file),true);
  if (($data['status'] ?? '')!=='success' || !empty($data['salesPageUnconfirmed'])) return null;
  $cutoff=gmdate('Y-m-d',$now-90*86400);
  $count=0;
  foreach (['loose','cib','new'] as $grade) {
    if (!is_array($data['sales'][$grade] ?? null)) return null;
    if ($backup) {
      $data['sales'][$grade]=array_values(array_filter($data['sales'][$grade],static function($row) use($cutoff,$saved) {
        $day=$row['date'] ?? '';
        return is_string($day) && preg_match('/^\d{4}-\d\d-\d\d$/D',$day)
          && $day>=$cutoff && $day<=gmdate('Y-m-d',$saved) && gmdate('Y-m-d',(int)strtotime($day.' UTC'))===$day
          && is_int($row['price'] ?? null) && $row['price']>0 && is_string($row['title'] ?? null) && trim($row['title'])!=='';
      }));
    }
    $count+=count($data['sales'][$grade]);
  }
  if (!$count && ($backup || empty($data['confirmedEmpty']) || $now-$saved>=SALES_EMPTY_SECONDS)) return null;
  if ($backup) $data['snapshotAt']=$saved;
  return $data;
}

function pc_saved_sales(string $id, string $root, int $now): ?array {
  if (!preg_match('/^[0-9]{1,10}$/D',$id)) return null;
  $path=$root.'/cache/sales-v4-'.$id.'.json';
  if ($fresh=pc_sales_snapshot($path,$now)) return $fresh;
  $saved=pc_sales_snapshot($path,$now,true);
  if (!$saved) return null;
  $saved['salesWarning']='Using PriceCharting sales saved '.gmdate('M j, Y',$saved['snapshotAt']).'. Review before labeling.';
  return $saved;
}

function pc_sales(string $id): void {
  if (!preg_match('/^[0-9]{1,10}$/D',$id)) fail(400,'Pass a PriceCharting product id.');
  $saved=pc_saved_sales($id,data_dir(),time());
  header('X-P2W-PC: '.($saved ? 'hit' : 'archive-miss'));
  respond(200,$saved ?? ['status'=>'success','archiveMissing'=>true,
    'sales'=>['loose'=>[],'cib'=>[],'new'=>[]]]);
}

function pc_sales_parse(string $id,string $html): array {
  $out = ['status' => 'success', 'sales' => [], 'barcodes' => pc_catalog_barcodes($html), 'asin' => pc_catalog_asin($html), 'gamestopUrl' => pc_gamestop_url($html)];
  $out['discContents'] = pc_disc_contents($html, $id);
  $hasSalesTable = false;
  $emptyTables = 0;
  foreach (['loose' => 'used', 'cib' => 'cib', 'new' => 'new'] as $cond => $cls) {
    $list = [];
    if (preg_match('#<div class="completed-auctions-' . $cls . '"[^>]*>(.*?)</table>#s', $html, $m)) {
      $hasSalesTable = true;
      // A changed row layout or a challenge is not evidence of zero sales.
      if (preg_match('#<table\b#i',$m[1]) && !preg_match('#<td\b|<tr\b[^>]*\bid\s*=|/itm/|js-price#i',$m[1])) $emptyTables++;
      preg_match_all('#<tr id="[^"]*">(.*?)</tr>#s', $m[1], $rows);
      foreach ($rows[1] as $row) {
        if (!preg_match('#class="js-price"\s*>\s*\$([\d,]+\.\d{2})#', $row, $pm)) continue;
        $date = preg_match('#class="date">\s*([\d-]{10})#', $row, $dm) ? $dm[1] : '';
        $title = '';
        $url = '';
        if (preg_match('#<td class="title">\s*<a[^>]*href="([^"]*)"[^>]*>(.*?)</a>#s', $row, $am)) {
          $url = html_entity_decode($am[1], ENT_QUOTES | ENT_HTML5, 'UTF-8');
          $title = trim(preg_replace('/\s+/', ' ', html_entity_decode(strip_tags($am[2]), ENT_QUOTES | ENT_HTML5, 'UTF-8')));
        }
        $list[] = [
          'date' => $date,
          'price' => (int)round((float)str_replace(',', '', $pm[1]) * 100),
          'title' => cut_text($title, 160),
          'url' => preg_match('#^https://#', $url) ? $url : '',
        ];
      }
    }
    $out['sales'][$cond] = $list;
  }
  // A successful HTTP status can still contain an error page. Recognized
  // empty tables are a valid result, even for games with no barcodes.
  if (!$hasSalesTable && !$out['barcodes'] && !$out['gamestopUrl']) $out['salesPageUnconfirmed'] = true;
  if ($emptyTables===3) $out['confirmedEmpty']=true;
  return $out;
}

// Saved floor-pricing sessions, all in one file: { id: { id, name, staff, created, updated, items: [...] } }.
// $update gets the whole set and returns [new set, result, changed?].
function floor_sessions(callable $update) {
  $fh = fopen(data_path('floor-sessions.json'), 'c+');
  if (!$fh) fail(500, 'Could not open the saved sessions on the server.');
  flock($fh, LOCK_EX);
  $all = json_decode((string)stream_get_contents($fh), true);
  if (!is_array($all)) $all = [];
  [$all, $result, $changed] = $update($all);
  if ($changed) {
    ftruncate($fh, 0);
    rewind($fh);
    fwrite($fh, (string)json_encode((object)$all, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));
    fflush($fh);
  }
  flock($fh, LOCK_UN);
  fclose($fh);
  return $result;
}

/* ------------------------------------------------------------------ Amazon (Selling Partner API) */

// The shop's own private SP-API app: Login-with-Amazon client id/secret + the refresh token from
// self-authorizing it. Kept in config.json with the other secrets; never sent to a browser.
function amazon_keys(): ?array {
  $a = config()['amazon'] ?? null;
  return is_array($a) && ($a['clientId'] ?? '') !== '' && ($a['clientSecret'] ?? '') !== '' && ($a['refreshToken'] ?? '') !== '' ? $a : null;
}

function amazon_error(int $status, string $body): string {
  if ($status === 429) return 'Amazon is temporarily limiting requests. Wait a moment, then use Retry Amazon. Other sources are shown while this check is incomplete.';
  $d = json_decode($body, true);
  $msg = $d['errors'][0]['message'] ?? $d['error_description'] ?? $d['error'] ?? '';
  return "Amazon returned HTTP $status" . ($msg !== '' ? ': ' . rtrim($msg, '.') . '.' : '.');
}

// A Login-with-Amazon access token (good for an hour), cached until 2 minutes before it expires.
function amazon_access_token(array $keys): string {
  $cache = read_json('amazon-token.json');
  if (is_array($cache) && ($cache['expires'] ?? 0) > time() + 120 && ($cache['for'] ?? '') === sha1($keys['refreshToken'])) return $cache['token'];
  // P2W_AMAZON_LWA / P2W_AMAZON_HOST point at a fake Amazon for local testing (like P2W_TRADEIN_DATA).
  $lwa = getenv('P2W_AMAZON_LWA') ?: 'https://api.amazon.com/auth/o2/token';
  [$status, $body, $error] = http_send('POST', $lwa, ['Content-Type: application/x-www-form-urlencoded'], http_build_query([
    'grant_type' => 'refresh_token', 'refresh_token' => $keys['refreshToken'],
    'client_id' => $keys['clientId'], 'client_secret' => $keys['clientSecret'],
  ]));
  if ($status === 0) fail(502, 'Could not reach Amazon: ' . $error);
  $d = json_decode($body, true);
  if ($status !== 200 || empty($d['access_token'])) fail(502, amazon_error($status, $body) . ' Check the Amazon keys in Settings.');
  write_atomic('amazon-token.json', (string)json_encode([
    'token' => $d['access_token'], 'expires' => time() + (int)($d['expires_in'] ?? 3600), 'for' => sha1($keys['refreshToken']),
  ]));
  return $d['access_token'];
}

// Catalog, individual offers and offer batches have independent paced queues.
function amazon_transport(array $keys, string $path, array $query = [], ?array $body = null): array {
  $token = amazon_access_token($keys);
  $host = getenv('P2W_AMAZON_HOST') ?: (!empty($keys['sandbox']) ? 'https://sandbox.sellingpartnerapi-na.amazon.com' : 'https://sellingpartnerapi-na.amazon.com');
  require_once __DIR__ . '/amazon-rate-limit.php';
  $operation = strpos($path, '/catalog/') === 0
    ? (preg_match('#/items/[^/]+$#', $path) ? 'catalog-item' : 'catalog-search') : ($body !== null ? 'offers-batch' : 'offers');
  [$status, $response, $error, $headers] = amazon_rate_request(data_path('amazon-throttle.lock'), $operation,
    static fn() => http_send($body === null ? 'GET' : 'POST', $host . $path . ($query ? '?' . http_build_query($query) : ''),
      ['x-amz-access-token: ' . $token, 'Accept: application/json', 'Content-Type: application/json'], $body === null ? null : json_encode($body)));
  if ($status === 429) header('Retry-After: ' . max(1, (int)($headers['retry-after'] ?? 5)));
  if ($status === 0) fail(502, 'Could not reach Amazon: ' . $error);
  return [$status, $response];
}
function amazon_get(array $keys, string $path, array $query): array { return amazon_transport($keys, $path, $query); }
function amazon_post(array $keys, string $path, array $body): array { return amazon_transport($keys, $path, [], $body); }

// Keep full titles and structured platforms: a shared UPC alone cannot identify a game.
function amazon_candidate(array $item): array {
  $summary = [];
  foreach ((array)($item['summaries'] ?? []) as $s) {
    if (($s['marketplaceId'] ?? '') === AMZ_MARKETPLACE) { $summary = $s; break; }
  }
  $platforms = [];
  foreach (['platform', 'hardware_platform'] as $field) {
    foreach ((array)($item['attributes'][$field] ?? []) as $a) {
      if (isset($a['marketplace_id']) && $a['marketplace_id'] !== AMZ_MARKETPLACE) continue;
      if (is_string($a['value'] ?? null)) $platforms[] = cut_text($a['value'], 120);
    }
  }
  $asin = (string)($item['asin'] ?? '');
  $barcodes = [];
  foreach ((array)($item['attributes']['externally_assigned_product_identifier'] ?? []) as $a) {
    if (isset($a['marketplace_id']) && $a['marketplace_id'] !== AMZ_MARKETPLACE) continue;
    if (in_array(strtolower((string)($a['type'] ?? '')), ['upc', 'ean', 'gtin'], true)
      && preg_match('/^\d{8,14}$/', (string)($a['value'] ?? ''))) $barcodes[] = (string)$a['value'];
  }
  foreach ((array)($item['identifiers'] ?? []) as $group) {
    if (($group['marketplaceId'] ?? '') !== AMZ_MARKETPLACE) continue;
    foreach ((array)($group['identifiers'] ?? []) as $id) {
      if (in_array(strtolower((string)($id['identifierType'] ?? '')), ['upc', 'ean', 'gtin'], true)
        && preg_match('/^\d{8,14}$/', (string)($id['identifier'] ?? ''))) $barcodes[] = (string)$id['identifier'];
    }
  }
  // Do not use brand: Nintendo can be the console brand on third-party games.
  // Prefer explicit publisher metadata, then the game's catalog manufacturer.
  $publishers = []; $publisherSource = null;
  foreach (['publisher', 'manufacturer'] as $field) {
    $values = [];
    foreach ((array)($item['attributes'][$field] ?? []) as $a) {
      if (isset($a['marketplace_id']) && $a['marketplace_id'] !== AMZ_MARKETPLACE) continue;
      if (is_string($a['value'] ?? null) && trim($a['value']) !== '') $values[] = cut_text(trim($a['value']), 160);
    }
    if ($field === 'manufacturer' && is_string($summary['manufacturer'] ?? null) && trim($summary['manufacturer']) !== '')
      $values[] = cut_text(trim($summary['manufacturer']), 160);
    if ($values) { $publishers = array_values(array_unique($values)); $publisherSource = 'amazon-' . $field; break; }
  }
  // Keep product-region evidence that is often absent from the short title.
  // Never use seller location, manufacturing country or barcode prefixes as region.
  $regionDetails = [];
  foreach (['product_description', 'bullet_point', 'video_game_region'] as $field) {
    foreach ((array)($item['attributes'][$field] ?? []) as $a) {
      if (isset($a['marketplace_id']) && $a['marketplace_id'] !== AMZ_MARKETPLACE) continue;
      if (!is_string($a['value'] ?? null)) continue;
      // Preserve separate facts in formatted descriptions. Removing a line
      // break entirely can turn "Contents<br>Manual only" into one word.
      // Inline emphasis must not split labels such as "Reg<b>ion</b>".
      $detail = preg_replace('~</?(?:p|div|li|ul|ol|br|hr|h[1-6]|tr|section)(?:\s[^>]*)?/?>~i', "\n", $a['value']);
      $detail = preg_replace('/(?:&nbsp;|&#160;|&#x0*a0;|\xC2\xA0)/i', ' ', strip_tags($detail));
      $detail = trim(preg_replace('/[ \t]*[\r\n][ \t\r\n]*/', "\n", $detail));
      if ($detail !== '') $regionDetails[] = cut_text($detail, 4000);
    }
  }
  $photos = [];
  foreach (($item['images'] ?? []) as $group) {
    if (($group['marketplaceId'] ?? '') !== AMZ_MARKETPLACE) continue;
    foreach (($group['images'] ?? []) as $image) {
      $variant = $image['variant'] ?? '';
      $link = $image['link'] ?? '';
      if (!preg_match('/^(MAIN|PT\d{2})$/D', $variant) || !is_string($link)
          || !preg_match('~^https://(?:m\.media-amazon\.com|images(?:-na)?\.ssl-images-amazon\.com)/images/I/[A-Za-z0-9_.,%+\-]+\.(?:jpg|jpeg|png|webp)$~iD', $link)) continue;
      if (!isset($photos[$variant]) || ($image['width'] ?? 0) > $photos[$variant]['width'])
        $photos[$variant] = ['url'=>$link, 'width'=>(int)($image['width'] ?? 0)];
    }
  }
  ksort($photos);
  return ['asin' => $asin, 'title' => cut_text((string)($summary['itemName'] ?? ''), 512),
    'photos' => array_slice(array_values(array_unique(array_column($photos, 'url'))), 0, 2),
    'regionDetails' => array_values(array_unique($regionDetails)),
    'barcodes' => array_values(array_unique($barcodes)),
    'publishers' => $publishers, 'publisherSource' => $publisherSource,
    'platforms' => array_values(array_unique($platforms)), 'url' => 'https://www.amazon.com/dp/' . rawurlencode($asin)];
}

function amazon_cache_file(array $keys, string $kind, array $query): string {
  $dir = data_path('cache');
  if (!is_dir($dir)) @mkdir($dir, 0700);
  return $dir . '/amz-' . ($kind === 'offers' ? 'v8' : 'v7') . '-' . $kind . '-' . sha1(json_encode([$query, AMZ_MARKETPLACE, !empty($keys['sandbox']), $keys['refreshToken']])) . '.json';
}

function amazon_identity_file(array $keys, string $asin): string {
  return amazon_cache_file($keys, 'catalog-v3', ['/catalog/2022-04-01/items/' . $asin,
    ['marketplaceIds'=>AMZ_MARKETPLACE, 'includedData'=>'summaries,attributes,identifiers,images']]);
}

function amazon_cached(string $file, ?int &$until = null): ?array {
  clearstatcache(true, $file);
  if (!is_file($file)) return null;
  $until = filemtime($file) + AMZ_CACHE_SECONDS;
  if (time() >= $until) return null;
  // A concurrent LOCK_EX can deny a cache read on Windows.
  $raw = @file_get_contents($file);
  if ($raw === false) return null;
  $value = json_decode($raw, true);
  if (!is_array($value)) return null;
  if (isset($value['_validUntil'])) {
    $until = min($until, (int)$value['_validUntil']);
    unset($value['_validUntil']);
    if (time() >= $until) return null;
  }
  return $value;
}
// A warm search can still have the cover missing from a later ASIN
// response. Share only Amazon's own images for an otherwise identical item.
// Keep the earlier expiry and skip busy files rather than delaying a scan.
function amazon_cached_catalog(array $keys, string $file, string $asin = ''): ?array {
  $page = amazon_cached($file, $pageUntil);
  if (($page['status'] ?? '') !== 'success' || $asin !== '') return $page;
  $counts = array_count_values(array_column($page['candidates'] ?? [], 'asin'));
  foreach ($page['candidates'] ?? [] as $row) {
    if (($counts[$row['asin'] ?? ''] ?? 0) !== 1 || empty($row['photos']) || empty($row['title']) || !preg_match('/^[A-Z0-9]{10}$/D', $row['asin'] ?? '')) continue;
    $identity = amazon_identity_file($keys, $row['asin']);
    $item = amazon_cached($identity, $identityUntil);
    if (($item['status'] ?? '') !== 'success' || ($item['candidates'] ?? []) !== [array_replace($row, ['photos'=>[]])]) continue;
    $handle = @fopen($identity, 'r+b');
    if (!$handle) continue;
    try {
      if (!flock($handle, LOCK_EX | LOCK_NB)) continue;
      // Fresh writes use LOCK_EX on the same file. Check again under
      // lock so a more recent edition, region or photo always wins.
      if (json_decode((string)stream_get_contents($handle), true) !== $item) continue;
      $item['candidates'][0]['photos'] = $row['photos'];
      $item['_validUntil'] = min($identityUntil, $pageUntil);
      $encoded = json_encode($item);
      if (!$encoded || !rewind($handle)) continue;
      if (fwrite($handle, $encoded) === strlen($encoded)) ftruncate($handle, strlen($encoded));
    } finally { fclose($handle); }
  }
  return $page;
}

// Coalesce the same cold lookup across computers. Locks contain no credentials.
function amazon_cache_lock(string $file) {
  $lock = fopen($file . '.lock', 'c+');
  $start = microtime(true);
  if (!$lock) fail(503, 'Amazon cache queue unavailable.');
  while (!flock($lock, LOCK_EX | LOCK_NB)) {
    if (microtime(true) - $start > 25) { fclose($lock); fail(429, 'The same Amazon lookup is still running. Retry shortly.'); }
    usleep(50000);
  }
  return $lock;
}
function amazon_unlock($lock): void { flock($lock, LOCK_UN); fclose($lock); }

function amazon_catalog_items(array $keys, string $upc = '', string $q = '', string $asin = '', string $pageToken = ''): array {
  if (strlen($pageToken) > 2048 || preg_match('/[\x00-\x1F]/', $pageToken) || ($asin !== '' && $pageToken !== '')) fail(400, 'Invalid catalog page token.');
  if ($asin !== '' && !preg_match('/^[A-Z0-9]{10}$/', $asin)) fail(400, 'Pass a valid Amazon ASIN.');
  if ($asin === '' && $upc === '' && (strlen(trim($q)) < 2 || strlen($q) > 240)) fail(400, 'Pass a title/platform search (2–240 characters).');
  if ($upc !== '' && !preg_match('/^\d{8,14}$/', $upc)) fail(400, 'Pass a valid UPC.');
  if ($upc !== '' && $q !== '') fail(400, 'Search by UPC or title, not both.');
  $query = ['marketplaceIds' => AMZ_MARKETPLACE, 'includedData' => 'summaries,attributes,identifiers,images'];
  $path = '/catalog/2022-04-01/items';
  if ($asin !== '') $path .= '/' . rawurlencode($asin);
  else {
    $query['pageSize'] = 20;
    if ($upc !== '') { $query['identifiers'] = $upc; $query['identifiersType'] = strlen($upc) === 14 ? 'GTIN' : (strlen($upc) === 13 || strlen($upc) === 8 ? 'EAN' : 'UPC'); }
    else { $query['keywords'] = trim($q); $query['keywordsLocale'] = 'en_US'; }
    if ($pageToken !== '') $query['pageToken'] = $pageToken;
  }
  $cacheFile = amazon_cache_file($keys, 'catalog-v3', [$path, $query]);
  if (($cached = amazon_cached_catalog($keys, $cacheFile, $asin)) !== null) return $cached;
  $lock = amazon_cache_lock($cacheFile);
  try {
    if (($cached = amazon_cached_catalog($keys, $cacheFile, $asin)) !== null) return $cached;
    [$status, $body] = amazon_get($keys, $path, $query);
    if ($status !== 200) fail($status === 429 ? 429 : 502, amazon_error($status, $body));
    $data = json_decode($body, true);
    // An error envelope or an incomplete page is not a successful empty
    // search. Leave it uncached so the existing recovery pass can read it.
    if ($asin === '' && (!is_array($data['items'] ?? null) || !empty($data['errors'])
        || array_values($data['items']) !== $data['items']))
      fail(502, 'Amazon catalog search returned an incomplete page.');
    $items = $asin !== '' ? [$data] : $data['items'];
    $candidates = [];
    foreach (array_slice($items, 0, 20) as $item) {
      if (is_array($item) && is_string($item['asin'] ?? null) && preg_match('/^[A-Z0-9]{10}$/D', $item['asin']))
        $candidates[] = amazon_candidate($item);
      elseif ($asin === '') fail(502, 'Amazon catalog returned a result without a valid ASIN.');
    }
    // An individual read can belong to a batch. Reject only this ASIN.
    if ($asin !== '' && (!empty($data['errors']) || ($candidates[0]['asin'] ?? '') !== $asin
        || trim($candidates[0]['title'] ?? '') === ''))
      return ['status'=>'incomplete','candidates'=>[],'more'=>false,'nextToken'=>''];
    $out = ['status' => 'success', 'candidates' => $candidates, 'more' => !empty($data['pagination']['nextToken']),
      'nextToken' => (string)($data['pagination']['nextToken'] ?? '')];
    @file_put_contents($cacheFile, json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), LOCK_EX);
    // Search already returned Amazon's own title/platform attributes. Reuse that
    // identity in offer checks instead of fetching the same ASIN metadata again.
    if ($asin !== '') return $out;
    foreach ($candidates as $candidate) {
      if (trim($candidate['title']) === '') continue;
      $identityFile = amazon_identity_file($keys, $candidate['asin']);
      // Another query may omit every photo of the same game. Keep the
      // existing entry and original expiry only if all other evidence agrees.
      if (!$candidate['photos']) {
        $previous = amazon_cached($identityFile)['candidates'][0] ?? null;
        if (!empty($previous['photos']) && array_replace($previous, ['photos'=>[]]) === $candidate) continue;
      }
      @file_put_contents($identityFile, json_encode(['status' => 'success', 'candidates' => [$candidate], 'more' => false, 'nextToken' => '']), LOCK_EX);
    }
    return $out;
  } finally { amazon_unlock($lock); }
}

function amazon_catalog(string $upc, string $q, string $pageToken = '', string $asin = ''): void {
  if ($asin !== '' && ($upc !== '' || $q !== '' || $pageToken !== '' || !preg_match('/^[A-Z0-9]{10}$/D', $asin)))
    fail(400, 'Pass a single Amazon product ID.');
  $keys = amazon_keys();
  if (!$keys) fail(400, 'Amazon is not set up. A manager can add the keys in Settings.');
  $result = amazon_catalog_items($keys, $upc, $q, $asin, $pageToken);
  // Follow only warm keyword pages. One HTTP response can carry a run of
  // cached pages without any additional Amazon calls or waiting for locks.
  // Preserve page tokens so clients still apply the same pagination checks.
  if ($q !== '' && $upc === '' && ($_GET['cachedPages'] ?? '') === '1') {
    $page = $result;
    $seen = [$pageToken => true];
    $budget = 768 * 1024;
    for ($i = 1; $i < 10 && !empty($page['more']); $i++) {
      $token = $page['nextToken'] ?? '';
      if (!is_string($token) || $token === '' || isset($seen[$token])) break;
      $seen[$token] = true;
      $query = ['marketplaceIds'=>AMZ_MARKETPLACE, 'includedData'=>'summaries,attributes,identifiers,images',
        'pageSize'=>20, 'keywords'=>trim($q), 'keywordsLocale'=>'en_US', 'pageToken'=>$token];
      $file = amazon_cache_file($keys, 'catalog-v3', ['/catalog/2022-04-01/items', $query]);
      $page = amazon_cached_catalog($keys, $file);
      if (!$page || ($budget -= strlen(json_encode($page))) < 0) break;
      $result['cachedPages'][] = ['token'=>$token, 'page'=>$page];
    }
  }
  respond(200, $result);
}

// Apply identical identity and delivered-price checks to the original
// endpoint and each batch member, before either can populate the shared cache.
function amazon_offer_valid($payload, string $asin, string $condition): bool {
  if (!is_array($payload['Offers'] ?? null) || array_values($payload['Offers']) !== $payload['Offers']) return false;
  foreach ([$payload, $payload['Identifier'] ?? []] as $identity) {
    if (!is_array($identity)) return false;
    foreach (['ASIN','Asin'] as $field)
      if (isset($identity[$field]) && $identity[$field] !== $asin) return false;
    foreach (['MarketplaceId','marketplaceId'] as $field)
      if (isset($identity[$field]) && $identity[$field] !== AMZ_MARKETPLACE) return false;
    if (isset($identity['ItemCondition']) && (!is_string($identity['ItemCondition'])
        || strcasecmp($identity['ItemCondition'], $condition) !== 0)) return false;
  }
  foreach ($payload['Offers'] as $offer) {
    foreach (['ListingPrice', 'Shipping'] as $field) {
      $money = $offer[$field] ?? null;
      $amount = $money['Amount'] ?? null;
      if (!is_numeric($amount) || !is_finite((float)$amount) || (float)$amount < 0
          || ($field === 'ListingPrice' && (float)$amount <= 0)
          || (isset($money['CurrencyCode']) && $money['CurrencyCode'] !== 'USD')) return false;
    }
  }
  return true;
}

// Both transports use this same output shape; title/platform always come from
// Amazon's server-side catalog cache, never caller-supplied evidence.
function amazon_offer_output(array $item, string $condition, array $payload): array {
  // Amazon's Summary.ListPrice is manufacturer-suggested, not a seller's
  // ListingPrice, Buy Box, lowest offer, or shipping-inclusive market price.
  $list = $payload['Summary']['ListPrice'] ?? [];
  $amount = $list['Amount'] ?? null;
  $msrp = ($list['CurrencyCode'] ?? '') === 'USD' && is_numeric($amount)
    && is_finite((float)$amount) && (float)$amount > 0 && (float)$amount <= 100000
    ? (int)round((float)$amount * 100) : null;
  $offers = [];
  foreach ((array)($payload['Offers'] ?? []) as $o) {
    $price = (float)($o['ListingPrice']['Amount'] ?? 0) + (float)($o['Shipping']['Amount'] ?? 0);
    if ($price <= 0) continue;
    $offers[] = ['price' => (int)round($price * 100), 'sub' => (string)($o['SubCondition'] ?? ''), 'fba' => !empty($o['IsFulfilledByAmazon'])];
  }
  usort($offers, static fn($a, $b) => $a['price'] <=> $b['price']);
  return ['status' => 'success', 'found' => true, 'condition' => $condition, 'asin' => $item['asin'],
    'title' => $item['title'], 'platforms' => $item['platforms'], 'barcodes' => $item['barcodes'] ?? [], 'url' => 'https://www.amazon.com/dp/' . rawurlencode($item['asin']),
    'publishers' => $item['publishers'] ?? [], 'publisherSource' => $item['publisherSource'] ?? null,
    'regionDetails' => $item['regionDetails'] ?? [],
    'count' => (int)($payload['Summary']['TotalOfferCount'] ?? count($offers)), 'lowest' => $offers[0]['price'] ?? null, 'offers' => $offers,
    'msrp' => $msrp, 'msrpSource' => $msrp !== null ? 'amazon-list-price' : null];
}
// Another search can update this ASIN while the offer and its original
// search page are both warm. Compare both records without transferring a
// price, overwriting the offer cache or fetching another Amazon page.
function amazon_offer_evidence(array $keys, array $offer): array {
  $asin = $offer['asin'] ?? '';
  if (empty($offer['found']) || !preg_match('/^[A-Z0-9]{10}$/D', $asin)) return $offer;
  $record = amazon_cached(amazon_identity_file($keys, $asin));
  $item = $record['candidates'][0] ?? [];
  if (($record['status'] ?? '') !== 'success' || ($item['asin'] ?? '') !== $asin || empty($item['title'])) return $offer;
  $fields = array_flip(['asin','title','platforms','barcodes','regionDetails','publishers','publisherSource']);
  $evidence = array_intersect_key($item, $fields);
  foreach ($evidence as $field => $value) {
    if (($offer[$field] ?? null) !== $value) {
      $offer['catalogEvidence'] = $evidence;
      break;
    }
  }
  return $offer;
}
function amazon_offers(string $upc, string $cond, string $asin = ''): void {
  $keys = amazon_keys();
  if (!$keys) fail(400, 'Amazon is not set up. A manager can add the keys in Settings.');
  if ($asin === '' && !preg_match('/^\d{8,14}$/', $upc)) fail(400, 'Pass a UPC or ASIN.');
  if ($asin !== '' && !preg_match('/^[A-Z0-9]{10}$/', $asin)) fail(400, 'Pass a valid Amazon ASIN.');
  $condition = $cond === 'new' ? 'New' : 'Used';
  $cacheFile = amazon_cache_file($keys, 'offers', [$upc, $asin, $condition]);
  if (($cached = amazon_cached($cacheFile)) !== null) respond(200, amazon_offer_evidence($keys, $cached));
  $lock = amazon_cache_lock($cacheFile);
  try {
    if (($out = amazon_cached($cacheFile)) === null) {
      $item = amazon_catalog_items($keys, $asin === '' ? $upc : '', '', $asin)['candidates'][0] ?? null;
      if (($asin !== '' && ($item['asin'] ?? '') !== $asin) || ($item && trim($item['title'] ?? '') === ''))
        fail(502, 'Amazon catalog identity was not confirmed.');
      $out = ['status' => 'success', 'found' => false, 'condition' => $condition];
      if ($item && !empty($item['asin'])) {
        [$status, $body] = amazon_get($keys, '/products/pricing/v0/items/' . rawurlencode($item['asin']) . '/offers',
          ['MarketplaceId' => AMZ_MARKETPLACE, 'ItemCondition' => $condition, 'CustomerType' => 'Consumer']);
        if ($status !== 200) fail($status === 429 ? 429 : 502, amazon_error($status, $body));
        $data = json_decode($body, true);
        if (!amazon_offer_valid($data['payload'] ?? null, $item['asin'], $condition) || !empty($data['errors']))
          fail(502, 'Amazon offer response was incomplete or mismatched.');
        $out = amazon_offer_output($item, $condition, $data['payload']);
      }
      @file_put_contents($cacheFile, json_encode($out), LOCK_EX);
    }
  } finally { amazon_unlock($lock); }
  respond(200, amazon_offer_evidence($keys, $out));
}

// Return individual failures without turning them into "no offers". The browser
// retains successful members and marks the whole search incomplete until retry.
function amazon_offers_batch(array $requests): void {
  if (!$requests || count($requests) > 20) fail(400, 'Pass between one and twenty offer checks.');
  $wanted = [];
  foreach ($requests as $r) {
    if (!is_array($r) || !is_string($r['asin'] ?? null) || !preg_match('/^[A-Z0-9]{10}$/', $r['asin']) || !in_array($r['cond'] ?? null, ['used', 'new'], true)) fail(400, 'Invalid Amazon offer check.');
    $wanted[$r['asin'] . ':' . $r['cond']] = ['asin' => $r['asin'], 'condition' => $r['cond'] === 'new' ? 'New' : 'Used'];
  }
  $keys = amazon_keys();
  if (!$keys) fail(400, 'Amazon is not set up. A manager can add the keys in Settings.');
  ksort($wanted); // Consistent lock order prevents overlapping batches deadlocking.
  $out = []; $pending = []; $locks = [];
  try {
    foreach ($wanted as $key => $r) {
      $file = amazon_cache_file($keys, 'offers', ['', $r['asin'], $r['condition']]);
      if (($cached = amazon_cached($file)) !== null) { $out[$key] = ['data' => $cached]; continue; }
      $locks[] = amazon_cache_lock($file);
      if (($cached = amazon_cached($file)) !== null) { $out[$key] = ['data' => $cached]; continue; }
      $item = amazon_catalog_items($keys, '', '', $r['asin'])['candidates'][0] ?? null;
      if (!$item || $item['asin'] !== $r['asin']) { $out[$key] = ['error' => 'Amazon catalog identity was not confirmed.', 'status' => 502]; continue; }
      $pending[$key] = $r + ['item' => $item, 'file' => $file];
    }
    $responses = []; $batchStatus = null;
    // Small warm-cache misses stay on individual offers' faster cadence. Six
    // or more uncached members benefit from the 20-member batch operation.
    if (count($pending) >= 6) {
      $body = ['requests' => array_values(array_map(static fn($r) => [
        'uri' => '/products/pricing/v0/items/' . $r['asin'] . '/offers', 'method' => 'GET',
        'MarketplaceId' => AMZ_MARKETPLACE, 'ItemCondition' => $r['condition'], 'CustomerType' => 'Consumer'], $pending))];
      [$batchStatus, $batchBody] = amazon_post($keys, '/batches/products/pricing/v0/itemOffers', $body);
      // No dependence on response order; duplicate identities make that member invalid.
      foreach ((array)(json_decode($batchBody, true)['responses'] ?? []) as $response) {
        if (!is_array($response) || !is_array($response['request'] ?? null)) continue;
        $request = $response['request'] ?? [];
        $key = (string)($request['Asin'] ?? '') . ':' . strtolower((string)($request['ItemCondition'] ?? ''));
        if (($request['MarketplaceId'] ?? '') !== AMZ_MARKETPLACE || !isset($pending[$key])) continue;
        $responses[$key] = array_key_exists($key, $responses) ? null : $response;
      }
    }
    foreach ($pending as $key => $r) {
      if ($batchStatus === null || in_array($batchStatus, [403, 404, 405, 501], true)) {
        // Older accounts/servers can still use the existing single-offer endpoint.
        [$status, $body] = amazon_get($keys, '/products/pricing/v0/items/' . $r['asin'] . '/offers',
          ['MarketplaceId' => AMZ_MARKETPLACE, 'ItemCondition' => $r['condition'], 'CustomerType' => 'Consumer']);
        $data = json_decode($body, true);
      } else {
        $response = $responses[$key] ?? [];
        $status = $batchStatus === 200 ? (int)($response['status']['statusCode'] ?? 502) : $batchStatus;
        $data = $response['body'] ?? [];
        if ($status === 429) {
          require_once __DIR__ . '/amazon-rate-limit.php';
          $headers = array_change_key_case((array)($response['headers'] ?? []), CASE_LOWER);
          amazon_rate_state(data_path('amazon-throttle.lock'), static function (&$state) use ($headers) {
            $now = microtime(true); $retry = (string)($headers['retry-after'] ?? '');
            $delay = is_numeric($retry) ? (float)$retry : max(0, (strtotime($retry) ?: 0) - $now);
            $state['cooldown'] = max((float)($state['cooldown'] ?? 0), $now + max(4, $delay));
          });
        }
      }
      $payload = $data['payload'] ?? [];
      if ($status !== 200 || !empty($data['errors']) || !amazon_offer_valid($payload, $r['asin'], $r['condition'])) {
        $out[$key] = ['error' => 'Amazon offer check failed or returned incomplete/mismatched evidence.', 'status' => $status === 200 ? 502 : $status];
        continue;
      }
      $value = amazon_offer_output($r['item'], $r['condition'], $payload);
      @file_put_contents($r['file'], json_encode($value), LOCK_EX);
      $out[$key] = ['data' => $value];
    }
  } finally { foreach (array_reverse($locks) as $lock) amazon_unlock($lock); }
  foreach ($out as $key => $row) {
    if (isset($row['data'])) $out[$key]['data'] = amazon_offer_evidence($keys, $row['data']);
  }
  respond(200, ['status' => 'success', 'results' => $out]);
}

// Every save of settings / hardware prices also goes in <name>-history.jsonl (newest last, the last
// HISTORY_KEEP kept), so a mistyped number can be found and undone. The first save also records the
// version it replaces.
function add_history(string $name, string $raw): void {
  $file = data_path($name . '-history.jsonl');
  $oneLine = function (string $json): string { return trim(str_replace(["\r", "\n"], ' ', $json)); }; // JSON strings never hold raw newlines
  $lines = is_file($file) ? (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: []) : [];
  if (!$lines && is_file(data_path($name . '.json'))) {
    $prev = $oneLine((string)file_get_contents(data_path($name . '.json')));
    if ($prev !== '' && $prev !== 'null' && is_array(json_decode($prev, true))) {
      $lines[] = '{"time":' . json_encode(gmdate('c', (int)filemtime(data_path($name . '.json')))) . ',"role":"before history","data":' . $prev . '}';
    }
  }
  $lines[] = '{"time":' . json_encode(gmdate('c')) . ',"role":' . json_encode(current_role()) . ',"data":' . $oneLine($raw) . '}';
  $lines = array_slice($lines, -HISTORY_KEEP);
  $tmp = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
  if (file_put_contents($tmp, implode("\n", $lines) . "\n", LOCK_EX) === false || !@rename($tmp, $file)) @unlink($tmp);
}

// The fields a manager may correct on a logged trade (PUT trades), checked and trimmed. Anything else
// in $c is ignored; id, time, role and edits can never be changed.
function clean_trade_changes(array $c): array {
  $money = function ($v): bool { return is_int($v) && $v >= 0 && $v <= 100000000; };
  $text = function ($v): string { return is_scalar($v) ? trim((string)$v) : ''; }; // never "Array" or a notice
  $out = [];
  foreach (['customer' => 'Customer', 'staff' => 'Staff name'] as $k => $label) {
    if (!array_key_exists($k, $c)) continue;
    $v = $text($c[$k]);
    if ($v === '') fail(400, "$label can't be blank.");
    $out[$k] = cut_text($v, 120);
  }
  if (array_key_exists('notes', $c)) {
    $v = $text($c['notes']);
    $out['notes'] = $v === '' ? null : cut_text($v, 1000);
  }
  if (array_key_exists('items', $c)) {
    if (!is_array($c['items']) || !$c['items'] || array_values($c['items']) !== $c['items'] || count($c['items']) > 500) fail(400, 'A trade needs at least one item.');
    $items = [];
    foreach ($c['items'] as $it) {
      if (!is_array($it)) fail(400, 'That item is not in the right format.');
      $name = $text($it['name'] ?? '');
      if ($name === '') fail(400, 'Every item needs a name.');
      $qty = $it['qty'] ?? 1;
      if (!is_int($qty) || $qty < 1 || $qty > 9999) fail(400, "Check the quantity for $name.");
      foreach (['cash', 'credit'] as $k) {
        if (array_key_exists($k, $it) && $it[$k] !== null && !$money($it[$k])) fail(400, "Check the $k amount for $name.");
      }
      $clean = ['name' => cut_text($name, 200), 'qty' => $qty, 'cash' => $it['cash'] ?? null, 'credit' => $it['credit'] ?? null];
      foreach (['platform', 'type', 'condition', 'note', 'upc', 'serial', 'detail'] as $k) {
        if (isset($it[$k]) && $text($it[$k]) !== '') $clean[$k] = cut_text($text($it[$k]), 500);
      }
      if (!empty($it['dontBuy'])) $clean['dontBuy'] = true;
      if (!empty($it['cashEdited'])) $clean['cashEdited'] = true;
      if (isset($it['creditBonus']) && is_numeric($it['creditBonus'])) $clean['creditBonus'] = $it['creditBonus'] + 0;
      if (isset($it['deductions']) && is_array($it['deductions'])) {
        $clean['deductions'] = array_values(array_map(function ($d) { return cut_text((string)$d, 120); }, array_filter($it['deductions'], 'is_string')));
      }
      $items[] = $clean;
    }
    $out['items'] = $items;
  }
  if (array_key_exists('payout', $c)) {
    $p = $c['payout'];
    if (!is_array($p) || !in_array($p['type'] ?? '', ['cash', 'credit', 'split'], true) || !$money($p['cash'] ?? null) || !$money($p['credit'] ?? null)) {
      fail(400, 'Check the payout amounts.');
    }
    // The amounts are what was paid, so they decide the type (a type left on "credit" with $0 credit and
    // $40 cash is a cash payout).
    $type = $p['type'];
    if ($p['cash'] > 0 && $p['credit'] > 0) $type = 'split';
    elseif ($p['cash'] > 0) $type = 'cash';
    elseif ($p['credit'] > 0) $type = 'credit';
    $out['payout'] = ['type' => $type, 'cash' => $p['cash'], 'credit' => $p['credit']];
  }
  if (array_key_exists('totals', $c)) {
    $t = $c['totals'];
    if (!is_array($t) || !$money($t['cash'] ?? null) || !$money($t['credit'] ?? null) || !is_int($t['count'] ?? null) || $t['count'] < 0) {
      fail(400, 'Check the trade totals.');
    }
    $out['totals'] = ['cash' => $t['cash'], 'credit' => $t['credit'], 'count' => $t['count']];
  }
  return $out;
}

// A trade-log line's time (UTC ISO, written by POST trades), without decoding the whole record.
function trade_time(string $line): string {
  return preg_match('/"time":"([^"]+)"/', $line, $m) ? $m[1] : '';
}

function clear_cache(): void {
  foreach ((array)glob(data_path('cache') . '/*.json') as $f) @unlink($f);
}

/* ------------------------------------------------------------------ routes */

// Server-rendered staff pages share the authenticated session without dispatching an API route.
if (defined('P2W_TRADEIN_PAGE') && P2W_TRADEIN_PAGE === true) return;

$method = (string)($_SERVER['REQUEST_METHOD'] ?? 'GET');
$route = trim((string)($_GET['route'] ?? ''), '/');

// Writes must be same-site JSON requests (blocks cross-site form posts).
if ($method !== 'GET') {
  if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) fail(415, 'Expected JSON.');
  if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin') === 'cross-site') fail(403, 'Cross-site request refused.');
}

switch ("$method $route") {
  case 'POST inspections/save':
  case 'POST inspections/search':
  case 'POST inspections/open':
    require_role('staff');
    require_once __DIR__ . '/inspections.php';
    inspection_request($route);
    break;

  case 'GET status':
    $role = current_role();
    respond(200, [
      'auth' => true,
      'setupNeeded' => config() === null,
      'role' => $role,
      'pcArchiveOnly' => $role !== null,
      'dailyGuide' => $role !== null ? pc_guide_status() : null,
      'tokenSet' => $role !== null && (string)(config()['token'] ?? '') !== '',
      'amazonSet' => $role !== null && amazon_keys() !== null,
      'floorAiSet' => $role !== null && floor_ai_enabled(config()),
      'floorAiKeySaved' => $role === 'manager' && !empty(config()['floorAiKey']),
      'saleLibrary' => $role !== null,
      'pairedSearch' => $role !== null && function_exists('curl_multi_init') && function_exists('curl_init'),
      'originalProxy' => $role !== null && is_file(data_path('ebay-cache-upstream.json')),
      'floorReplay' => $role !== null,
      'compSniperSet' => $role !== null && !empty(config()['compSniperKey']),
      'amazonSandbox' => $role !== null && !empty(config()['amazon']['sandbox']),
    ]);

  case 'POST setup':
    guard_login_rate();
    $in = json_body();
    $lock = fopen(data_path('setup.lock'), 'c');
    flock($lock, LOCK_EX);
    if (read_json('config.json') !== null) fail(409, 'Setup has already been done. Log in instead.');
    $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string)($in['code'] ?? '')));
    if (!hash_equals(SETUP_CODE_SHA256, hash('sha256', $code))) {
      record_login(false);
      fail(400, 'That setup code is not right.');
    }
    $staff = (string)($in['staffPassword'] ?? '');
    $manager = (string)($in['managerPassword'] ?? '');
    check_password_rules($staff, $manager);
    $token = trim((string)($in['token'] ?? ''));
    if ($token !== '' && !ctype_alnum($token)) fail(400, "That doesn't look like a PriceCharting token (letters and numbers only).");
    $cfg = [
      'staffHash' => password_hash($staff, PASSWORD_DEFAULT),
      'managerHash' => password_hash($manager, PASSWORD_DEFAULT),
      'secret' => bin2hex(random_bytes(32)),
      'sessionVersion' => 1,
      'token' => $token,
    ];
    save_config($cfg);
    flock($lock, LOCK_UN);
    record_login(true);
    set_login_cookie('manager', $cfg);
    respond(200, ['ok' => true, 'role' => 'manager']);

  case 'POST login':
    $cfg = config();
    if (!$cfg) fail(409, 'The calculator has not been set up yet.');
    guard_login_rate();
    $password = (string)(json_body()['password'] ?? '');
    $role = password_verify($password, $cfg['managerHash']) ? 'manager'
      : (password_verify($password, $cfg['staffHash']) ? 'staff' : null);
    record_login($role !== null);
    if ($role === null) fail(400, 'Wrong password.');
    set_login_cookie($role, $cfg);
    respond(200, ['ok' => true, 'role' => $role]);

  case 'POST logout':
    clear_login_cookie();
    respond(200, ['ok' => true]);

  case 'GET settings':
  case 'GET hardware':
    require_role('staff');
    $file = $route . '.json';
    respond_raw(200, is_file(data_path($file)) ? (string)file_get_contents(data_path($file)) : 'null');

  case 'PUT settings':
  case 'PUT hardware':
    require_role('manager');
    $raw = (string)file_get_contents('php://input');
    $data = json_decode($raw, true);
    $valid = $route === 'hardware' ? (is_array($data) && array_values($data) === $data) : (is_array($data) && array_values($data) !== $data);
    if (!$valid) fail(400, 'That data is not in the right format.');
    add_history($route, $raw);
    write_atomic($route . '.json', $raw);
    respond(200, ['ok' => true]);

  // Saved versions of settings or hardware prices, newest first: [{ time, role, data }].
  case 'GET history':
    require_role('manager');
    $of = (string)($_GET['of'] ?? '');
    if (!in_array($of, ['settings', 'hardware'], true)) fail(400, 'Pass of=settings or of=hardware.');
    $file = data_path($of . '-history.jsonl');
    $lines = is_file($file) ? (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: []) : [];
    respond_raw(200, '[' . implode(',', array_reverse($lines)) . ']');

  case 'PUT token':
    require_role('manager');
    $token = trim((string)(json_body()['token'] ?? ''));
    if ($token !== '' && !ctype_alnum($token)) fail(400, "That doesn't look like a PriceCharting token (letters and numbers only).");
    $cfg = config();
    $guideLock=pc_guide_lock();
    $changed=$token==='' || $token!==($cfg['token']??'');
    if ($changed) pc_guide_clear();
    $cfg['token'] = $token;
    save_config($cfg);
    // Re-saving the same token must not erase the only archived sales.
    if ($changed) clear_cache();
    respond(200, ['tokenSet' => $token !== '']);

  case 'PUT passwords':
    require_role('manager');
    $in = json_body();
    $cfg = config();
    $staff = (string)($in['staffPassword'] ?? '');
    $manager = (string)($in['managerPassword'] ?? '');
    if ($staff === '' && $manager === '') fail(400, 'Enter at least one new password.');
    foreach ([$staff, $manager] as $p) {
      if ($p !== '' && strlen($p) < MIN_PASSWORD_LENGTH) fail(400, 'Passwords must be at least ' . MIN_PASSWORD_LENGTH . ' characters.');
    }
    // The two passwords must differ - including against whichever one isn't changing.
    $same = ($staff !== '' && $manager !== '' && $staff === $manager)
      || ($staff !== '' && $manager === '' && password_verify($staff, $cfg['managerHash']))
      || ($manager !== '' && $staff === '' && password_verify($manager, $cfg['staffHash']));
    if ($same) fail(400, 'The staff and manager passwords must be different.');
    if ($staff !== '') $cfg['staffHash'] = password_hash($staff, PASSWORD_DEFAULT);
    if ($manager !== '') $cfg['managerHash'] = password_hash($manager, PASSWORD_DEFAULT);
    $cfg['sessionVersion'] = (int)$cfg['sessionVersion'] + 1; // log out every device
    save_config($cfg);
    set_login_cookie('manager', $cfg); // ...except this one
    respond(200, ['ok' => true]);

  case 'PUT pc/guide':
    require_role('manager');
    $link=json_body()['link']??null;
    if (!is_string($link)) fail(400,'Enter the CSV link.');
    pc_guide_configure(trim($link));
    respond(200,pc_guide_status());

  case 'POST pc/guide-sync':
    require_role('staff');
    respond(200,pc_guide_sync());

  case 'GET sealed/market':
    require_role('staff');
    $file = __DIR__ . '/sealed-market.php';
    $snapshot = @fopen($file, 'rb');
    if (!$snapshot || trim((string)fgets($snapshot)) !== '<?php exit; __halt_compiler();') {
      fail(503, 'Sealed market unavailable. Verify the market price manually.');
    }
    fpassthru($snapshot);
    fclose($snapshot);
    exit;

  case 'GET pc/product':
    require_role('staff');
    foreach (['id', 'upc', 'q'] as $param) {
      if (isset($_GET[$param]) && $_GET[$param] !== '') pricecharting('product', $param, (string)$_GET[$param]);
    }
    fail(400, 'Pass id, upc, or q.');

  case 'GET pc/products':
    require_role('staff');
    $q = (string)($_GET['q'] ?? '');
    if ($q === '') fail(400, 'Pass q.');
    pricecharting('products', 'q', $q);

  // Trade log: one JSON object per line, one file per month (trades/2026-09.jsonl). No delete route;
  // managers can correct a trade with PUT trades, which keeps what it said before (below).
  case 'POST trades':
    require_role('staff');
    $raw = (string)file_get_contents('php://input');
    if (strlen($raw) > 262144) fail(413, 'That trade is too large to save.');
    $record = json_decode($raw, true);
    if (!is_array($record) || array_values($record) === $record || !is_array($record['items'] ?? null) || !$record['items']) {
      fail(400, 'That trade is not in the right format.');
    }
    $record = ['id' => bin2hex(random_bytes(6)), 'time' => gmdate('c'), 'role' => current_role()] + $record;
    $dir = data_path('trades');
    if (!is_dir($dir) && !@mkdir($dir, 0700)) fail(500, 'Could not create the trade log folder.');
    $line = json_encode($record, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
    if (file_put_contents($dir . '/' . gmdate('Y-m') . '.jsonl', $line, FILE_APPEND | LOCK_EX) === false) fail(500, 'Could not save the trade.');
    respond(200, ['ok' => true, 'id' => $record['id'], 'time' => $record['time']]);

  // Managers can correct a logged trade: { id, month: "YYYY-MM" (UTC, from its time), reason, changes }.
  // The record is rewritten in place in its month file, under the same lock POST trades appends with,
  // and what it looked like before goes on its "edits" list with when, which login, and why. Records are
  // never deleted. Returns the updated record.
  case 'PUT trades':
    require_role('manager');
    $raw = (string)file_get_contents('php://input');
    if (strlen($raw) > 262144) fail(413, 'That trade is too large to save.');
    $in = json_decode($raw, true);
    if (!is_array($in)) fail(400, 'That edit is not in the right format.');
    $id = is_string($in['id'] ?? null) ? $in['id'] : '';
    $month = is_string($in['month'] ?? null) ? $in['month'] : '';
    if (!preg_match('/^[a-f0-9]{12}$/', $id) || !preg_match('/^\d{4}-\d{2}$/', $month)
        || !is_array($in['changes'] ?? null) || array_values($in['changes']) === $in['changes']) {
      fail(400, 'That edit is not in the right format.');
    }
    $reason = is_string($in['reason'] ?? null) ? cut_text(trim($in['reason']), 300) : '';
    if ($reason === '') fail(400, 'Say why the trade is being changed.');
    $changes = clean_trade_changes($in['changes']);
    $file = data_path('trades') . '/' . $month . '.jsonl';
    if (!is_file($file)) fail(404, 'That trade was not found.');
    $fh = fopen($file, 'c+');
    if (!$fh) fail(500, 'Could not open the trade log.');
    flock($fh, LOCK_EX); // released at exit, so the fail()s below can't leave it locked
    $lines = explode("\n", rtrim((string)stream_get_contents($fh), "\n"));
    $updated = null;
    foreach ($lines as $i => $line) {
      if (strpos($line, '"id":"' . $id . '"') === false) continue;
      $rec = json_decode($line, true);
      if (!is_array($rec) || ($rec['id'] ?? '') !== $id) continue;
      $before = [];
      foreach ($changes as $k => $v) {
        $old = $rec[$k] ?? null;
        if (json_encode($old) === json_encode($v)) continue;
        $before[$k] = $old;
        if ($v === null) unset($rec[$k]); else $rec[$k] = $v;
      }
      if (!$before) fail(400, 'Nothing was changed.');
      $rec['edits'] = array_merge((array)($rec['edits'] ?? []), [['time' => gmdate('c'), 'role' => current_role(), 'reason' => $reason, 'before' => $before]]);
      $lines[$i] = json_encode($rec, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
      $updated = $rec;
      break;
    }
    if ($updated === null) fail(404, 'That trade was not found.');
    @copy($file, $file . '.bak'); // the month as it was, in case a rewrite is ever cut short
    ftruncate($fh, 0);
    rewind($fh);
    if (fwrite($fh, implode("\n", $lines) . "\n") === false) fail(500, 'Could not save the change. The backup is ' . basename($file) . '.bak.');
    fflush($fh);
    flock($fh, LOCK_UN);
    fclose($fh);
    respond(200, ['ok' => true, 'record' => $updated]);

  // q = substring search; from/to = UTC ISO times (from inclusive, to exclusive) for a date range,
  // which also raises the cap from LOG_MAX to LOG_MAX_RANGE (end-of-day totals, export).
  case 'GET trades':
    require_role('staff');
    $q = strtolower(trim((string)($_GET['q'] ?? '')));
    $from = (string)($_GET['from'] ?? '');
    $to = (string)($_GET['to'] ?? '');
    foreach ([$from, $to] as $t) {
      if ($t !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+00:00$/', $t)) fail(400, 'Dates must look like 2026-10-07T04:00:00+00:00.');
    }
    $max = ($from !== '' || $to !== '') ? LOG_MAX_RANGE : LOG_MAX;
    $found = [];
    $files = glob(data_path('trades') . '/*.jsonl') ?: [];
    rsort($files); // newest month first
    foreach (array_slice($files, 0, 36) as $file) { // search back 3 years
      if ($from !== '' && basename($file, '.jsonl') < substr($from, 0, 7)) break; // whole month is before the range
      $lines = file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];
      for ($i = count($lines) - 1; $i >= 0 && count($found) < $max; $i--) { // newest first
        $time = ($from !== '' || $to !== '') ? trade_time($lines[$i]) : '';
        if ($to !== '' && $time >= $to) continue;
        if ($from !== '' && $time < $from) break 2; // everything older is outside the range too
        if ($q === '' || strpos(strtolower($lines[$i]), $q) !== false) $found[] = $lines[$i];
      }
      if (count($found) >= $max) break;
    }
    respond_raw(200, '[' . implode(',', $found) . ']');

  case 'GET pc/sales-saved':
    require_role('staff');
    $ids=explode(',',(string)($_GET['ids']??''));
    if (count($ids)>16) fail(400,'Too many related editions.');
    $saved=[];
    foreach (array_unique($ids) as $id) {
      if (!preg_match('/^[1-9]\d{0,9}$/D',$id)) fail(400,'Invalid edition.');
      $hit=pc_saved_sales($id,data_dir(),time());
      if ($hit) $saved[$id]=$hit;
    }
    respond(200,['pages'=>(object)$saved]);

  case 'GET pc/sales':
    require_role('staff');
    pc_sales((string)($_GET['id'] ?? ''));

  case 'POST ebay/search-pair':
  case 'GET ebay/search-wait':
  case 'POST ebay/search-release':
  case 'POST ebay/item-pause':
    require_role('staff');
    require_once __DIR__ . '/ebay-sales-cache.php';
    require_once __DIR__ . '/ebay-cache-upstream.php';
    if ($route==='ebay/search-wait') respond(200,ebay_scan_lease($_GET,'wait')??[]);
    if ($route==='ebay/search-release') {
      $in=json_decode(ebay_sales_cache_body(),true);
      ebay_scan_lease($_GET,'release',is_string($in['owner']??null)?$in['owner']:'');
      respond(200,['ok'=>true]);
    }
    if ($route==='ebay/item-pause') {
      $in=json_decode(ebay_sales_cache_body(),true);
      if (!is_array($in) || !$in || !ebay_read_pause($_GET,$in)) fail(400,'Invalid unreadable listing.');
      respond(200,['ok'=>true]);
    }
    if (!function_exists('curl_multi_init') || !function_exists('curl_init')) fail(503,'Combined search unavailable.');
    [$status,$response]=ebay_search_pair($_GET);
    respond($status,$response);

  case 'GET ebay/sales-cache':
  case 'POST ebay/sales-cache':
    require_role('staff');
    require_once __DIR__ . '/ebay-sales-cache.php';
    // Keep older store=site clients on their own revision history.
    if (($_GET['store'] ?? '') === 'site') ebay_sales_cache_request($method, $_GET);
    require_once __DIR__ . '/ebay-cache-upstream.php';
    ebay_sales_cache_upstream($method, $_GET);

  case 'GET ebay/item-cache':
  case 'POST ebay/item-cache':
    require_role('staff');
    require_once __DIR__ . '/ebay-sales-cache.php';
    require_once __DIR__ . '/ebay-cache-upstream.php';
    ebay_sales_cache_upstream($method, $_GET, true);

  case 'GET ebay/search-progress':
  case 'POST ebay/search-progress':
    require_role('staff');
    require_once __DIR__ . '/ebay-sales-cache.php';
    ebay_sales_cache_request($method, $_GET, true);

  case 'GET gamestop/stock':
    require_role('staff');
    require_once __DIR__ . '/gamestop-stock.php';
    gamestop_stock((string)($_GET['url'] ?? ''));

  case 'POST floor-recent':
    require_role('staff');
    $raw = (string)file_get_contents('php://input');
    if (strlen($raw) > 262144) fail(413, 'Research evidence too large to share.');
    $input = json_decode($raw, true);
    if (!is_array($input)) fail(400, 'Invalid recent research.');
    require_once __DIR__ . '/floor-recent.php';
    floor_recent_request($input);
    break;

  case 'GET floor-sessions':
    require_role('staff');
    $id = (string)($_GET['id'] ?? '');
    $result = floor_sessions(function ($all) use ($id) {
      if ($id !== '') return [$all, $all[$id] ?? null, false];
      $list = [];
      foreach ($all as $s) {
        $list[] = ['id' => $s['id'], 'name' => $s['name'], 'staff' => $s['staff'] ?? '', 'updated' => $s['updated'], 'count' => count($s['items'] ?? [])];
      }
      usort($list, function ($a, $b) { return strcmp($b['updated'], $a['updated']); });
      return [$all, $list, false];
    });
    if ($id !== '' && $result === null) fail(404, 'That session was deleted.');
    respond(200, $result);

  case 'PUT floor-sessions':
    require_role('staff');
    $raw = (string)file_get_contents('php://input');
    if (strlen($raw) > 524288) fail(413, 'That session is too large to save. Split it into two.');
    $in = json_decode($raw, true);
    $name = trim((string)($in['name'] ?? ''));
    if (!is_array($in) || $name === '' || !is_array($in['items'] ?? null)) fail(400, 'A session needs a name and a list of games.');
    $id = (string)($in['id'] ?? '');
    if ($id !== '' && !preg_match('/^[a-f0-9]{12}$/', $id)) fail(400, 'That session id is not valid.');
    // baseUpdated = the session's "updated" time when this browser opened or last saved it. If someone
    // saved it since, refuse (409) instead of silently overwriting their games; force = overwrite anyway.
    $base = (string)($in['baseUpdated'] ?? '');
    $saved = floor_sessions(function ($all) use ($in, $id, $name, $base) {
      if ($id !== '' && isset($all[$id]) && $base !== '' && $all[$id]['updated'] !== $base && empty($in['force'])) {
        return [$all, ['conflict' => true, 'updated' => $all[$id]['updated'], 'staff' => $all[$id]['staff'] ?? ''], false];
      }
      $now = gmdate('c');
      if ($id === '' || !isset($all[$id])) $id = bin2hex(random_bytes(6));
      $all[$id] = [
        'id' => $id, 'name' => cut_text($name, 80), 'staff' => cut_text(trim((string)($in['staff'] ?? '')), 60),
        'created' => $all[$id]['created'] ?? $now, 'updated' => $now, 'items' => array_values($in['items']),
      ];
      if (count($all) > MAX_FLOOR_SESSIONS) { // drop the oldest
        uasort($all, function ($a, $b) { return strcmp($b['updated'], $a['updated']); });
        $all = array_slice($all, 0, MAX_FLOOR_SESSIONS, true);
      }
      return [$all, ['id' => $id, 'updated' => $now], true];
    });
    if (!empty($saved['conflict'])) {
      respond(409, ['status' => 'error', 'error-message' => 'Someone else saved this session since you opened it.', 'conflict' => $saved]);
    }
    respond(200, ['ok' => true] + $saved);

  case 'DELETE floor-sessions':
    require_role('staff');
    $id = (string)($_GET['id'] ?? '');
    floor_sessions(function ($all) use ($id) { unset($all[$id]); return [$all, null, true]; });
    respond(200, ['ok' => true]);

  case 'GET amazon/catalog':
    require_role('staff');
    amazon_catalog((string)($_GET['upc'] ?? ''), (string)($_GET['q'] ?? ''), (string)($_GET['pageToken'] ?? ''), (string)($_GET['asin'] ?? ''));

  case 'POST amazon/offers-batch':
    require_role('staff');
    $batch = json_body();
    if (!is_array($batch['requests'] ?? null)) fail(400, 'Pass a list of Amazon offer checks.');
    amazon_offers_batch($batch['requests']);

  case 'GET amazon/offers':
    require_role('staff');
    amazon_offers((string)($_GET['upc'] ?? ''), (string)($_GET['cond'] ?? 'used'), (string)($_GET['asin'] ?? ''));

  // Save the Amazon keys. Blank fields keep what's saved; {"clear": true} removes them all.
  case 'PUT amazon':
    require_role('manager');
    $in = json_body();
    $cfg = config();
    $amz = !empty($in['clear']) ? [] : (array)($cfg['amazon'] ?? []);
    if (empty($in['clear'])) {
      foreach (['clientId', 'clientSecret', 'refreshToken'] as $k) {
        $v = trim((string)($in[$k] ?? ''));
        if ($v === '') continue;
        if (strlen($v) > 2000 || preg_match('/\s/', $v)) fail(400, "That $k doesn't look right. Copy it again from Amazon.");
        $amz[$k] = $v;
      }
      if (array_key_exists('sandbox', $in)) $amz['sandbox'] = !empty($in['sandbox']);
    }
    $cfg['amazon'] = $amz;
    save_config($cfg);
    @unlink(data_path('amazon-token.json'));
    foreach ((array)glob(data_path('cache') . '/amz-*.json') as $f) @unlink($f);
    respond(200, ['amazonSet' => amazon_keys() !== null, 'amazonSandbox' => !empty($amz['sandbox'])]);

  case 'PUT floor/compsniper-key':
    require_role('manager');
    $key = json_body()['key'] ?? null;
    if (!is_string($key) || ($key !== '' && !preg_match('/^cs_live_[A-Za-z0-9_-]{16,200}$/D', $key)))
      fail(400, 'Enter a CompSniper live API key.');
    $cfg = config();
    $cfg['compSniperKey'] = $key;
    save_config($cfg);
    respond(200, ['compSniperSet' => $key !== '']);

  // A cache probe must never contact the provider, including on a miss.
  case 'GET floor/compsniper-original':
    require_role('staff');
    require_once __DIR__ . '/compsniper.php';
    $lookup = comp_request(['itemId'=>$_GET['itemId'] ?? '']);
    respond(200, ['data'=>comp_cached($lookup)]);

  case 'POST floor/compsniper':
    require_role('staff');
    require_once __DIR__ . '/compsniper.php';
    $lookup = json_body();
    if (($lookup['fresh'] ?? false) === true) require_role('manager');
    $ranked=null;
    $reply=comp_lookup($lookup, config()['compSniperKey'] ?? '',null,$ranked);
    if (isset($lookup['replay']) && !isset($lookup['itemId'])) {
      try {
        require_once __DIR__.'/floor-replay.php';
        replay_append(data_dir(),replay_search($lookup,$reply,$ranked));
        $reply['recorded']=true;
      } catch (Throwable $e) { $reply['recorded']=false; }
    }
    respond(200,$reply);

  case 'POST floor/replay-device':
    require_role('manager');
    if (!is_https()) fail(403,'HTTPS required.');
    $digest = json_body()['digest'] ?? null;
    if (!is_string($digest) || ($digest !== '' && !preg_match('/^[a-f0-9]{64}$/D',$digest))) {
      fail(400,'Invalid pairing code.');
    }
    write_atomic('replay-device.json', json_encode($digest === '' ? [] : [
      'digest'=>$digest, 'version'=>config()['sessionVersion']
    ]));
    respond(200,['connected'=>$digest !== '']);

  case 'GET floor/replay':
    // A paired device can only read this export. Never grant a role or cookie.
    if (isset($_SERVER['HTTP_X_P2W_REPLAY'])) {
      $key = $_SERVER['HTTP_X_P2W_REPLAY'];
      $device = read_json('replay-device.json');
      if (!is_https() || !config() || !preg_match('/^[a-f0-9]{64}$/D',$key)
          || !isset($device['version'], $device['digest'])
          || $device['version'] !== config()['sessionVersion']
          || !hash_equals($device['digest'],hash('sha256',$key))) fail(403,'Archive device unavailable.');
    } else {
      require_role('manager');
    }
    require_once __DIR__.'/floor-replay.php';
    replay_download(data_dir());
    break;

  case 'POST floor/replay':
    require_role('staff');
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0)>65536) fail(413,'Review too large.');
    require_once __DIR__.'/floor-replay.php';
    try {
      replay_append(data_dir(),replay_check(json_body()));
      respond(200,['recorded'=>true]);
    } catch (InvalidArgumentException|TypeError $e) { fail(400,'Invalid review.'); }
      catch (Throwable $e) { fail(503,'Archive unavailable.'); }
    break;

  case 'GET floor/ai-usage':
    require_role('manager');
    require_once __DIR__ . '/floor-ai.php';
    respond(200, floor_ai_usage());

  case 'PUT floor/ai-key':
    require_role('manager');
    $in = json_body();
    $key = $in['key'] ?? null;
    $cfg = config();
    if (array_key_exists('enabled', $in)) {
      if (!is_bool($in['enabled'])) fail(400, 'Choose on or off.');
      if ($in['enabled'] && empty($cfg['floorAiKey'])) fail(400, 'Save a project key first.');
      $cfg['floorAiEnabled'] = $in['enabled'];
    } elseif (!empty($in['disable'])) {
      $cfg['floorAiEnabled'] = false; // Older open manager tabs.
    } else {
      if (!is_string($key) || !preg_match('/^sk-[A-Za-z0-9_-]{20,500}$/D', $key)) fail(400, 'Enter a valid project key.');
      $cfg['floorAiKey'] = $key;
      $cfg['floorAiEnabled'] = !empty($in['saveOnly']) ? floor_ai_enabled(config()) : true;
    }
    save_config($cfg);
    respond(200, ['enabled' => floor_ai_enabled($cfg), 'keySaved' => !empty($cfg['floorAiKey'])]);

  case 'POST floor/sale-import':
    require_role('staff');
    require_once __DIR__.'/sale-import.php';
    require_once __DIR__.'/ebay-sales-cache.php';
    require_once __DIR__.'/ebay-cache-upstream.php';
    try {
      respond(200,sale_import_step(data_dir(),time(),static function($params) {
        [$status,$data]=ebay_cache_exchange('GET',$params,true);
        return $status===200 ? ($data['item'] ?? []) : null;
      }));
    } catch (Throwable $e) { fail(503,'History import paused. Retry to resume.'); }
    break;

  case 'GET floor/sale-library':
  case 'POST floor/sale-library':
    require_role('staff');
    require_once __DIR__ . '/sale-library.php';
    if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0)>65536) fail(413,'Listing too large.');
    try {
      if ($method==='GET' && is_string($_GET['q'] ?? null))
        respond(200,['games'=>sale_book_catalog(data_dir(),$_GET['q'])]);
      respond(200,sale_book(data_dir(), $_GET, $method==='POST' ? json_body() : null, time()));
    } catch (InvalidArgumentException $e) {
      fail(400,'Invalid sale record.');
    } catch (Throwable $e) {
      fail(503,'Saved listings temporarily unavailable.');
    }
    break;

  case 'GET floor/history':
  case 'POST floor/history':
    $writing = $method === 'POST';
    require_role($writing ? 'staff' : 'manager');
    require_once __DIR__ . '/floor-history.php';
    $decision = null;
    if ($writing) {
      if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 65536) fail(413, 'Decision too large.');
      $decision = floor_history_clean(json_body(), current_role());
      if (!$decision) fail(400, 'Invalid price decision.');
    }
    try {
      respond(200, floor_history_store(data_dir(), $decision, is_string($_GET['q'] ?? null) ? $_GET['q'] : ''));
    } catch (Throwable $e) {
      fail(503, 'Price history is temporarily unavailable.');
    }
    break;

  case 'GET floor/loose-description':
    require_role('staff');
    $item = $_GET['item'] ?? '';
    if (!is_string($item) || !preg_match('/^\d{9,15}$/D', $item)) fail(400, 'Invalid eBay item number.');
    require_once __DIR__ . '/floor-ai.php';
    respond(200, ['item'=>$item, 'description'=>floor_ai_seller_description($item, true)]);

  case 'POST floor/ai-price':
  case 'POST floor/ai-search':
  case 'POST floor/ai-amazon':
  case 'POST floor/ai-sale':
    require_role('staff');
    if (!floor_ai_enabled(config())) fail(409, 'AI pricing is off.');
    require_once __DIR__ . '/floor-ai.php';
    if ($route === 'floor/ai-search') floor_ai_search(json_body(), (string)(config()['floorAiKey'] ?? ''));
    if ($route === 'floor/ai-amazon') floor_ai_amazon(json_body(), (string)(config()['floorAiKey'] ?? ''));
    if ($route === 'floor/ai-sale') floor_ai_sale(json_body(), (string)(config()['floorAiKey'] ?? ''));
    floor_ai_price(json_body(), (string)(config()['floorAiKey'] ?? ''));
    break;

  case 'GET amazon/test':
    require_role('manager');
    $keys = amazon_keys();
    if (!$keys) fail(400, 'Save all three Amazon keys first.');
    @unlink(data_path('amazon-token.json'));
    amazon_access_token($keys);
    respond(200, ['ok' => true, 'sandbox' => !empty($keys['sandbox'])]);

  default:
    fail(404, "No route for $method $route");
}
