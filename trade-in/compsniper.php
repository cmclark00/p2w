<?php
declare(strict_types=1);

// Authenticated router only. No customer, inventory or trade data is sent.
function comp_request(array $in): string {
  if (isset($in['itemId'])) {
    if (!is_string($in['itemId']) || !preg_match('/^\d{9,15}$/D', $in['itemId'])) fail(400, 'Invalid listing ID.');
    return 'items/details?itemId=' . $in['itemId'];
  }
  $q = is_string($in['keyword'] ?? null) ? trim($in['keyword']) : '';
  $sort = $in['sort'] ?? '';
  if ($q === '' || strlen($q) > 200 || !in_array($sort, ['quantityAscending','lastSoldDescending'], true))
    fail(400, 'Check the game name and sort order.');
  $today = new DateTimeImmutable('today', new DateTimeZone('America/Los_Angeles'));
  return 'research/sold?' . http_build_query(['keyword'=>$q, 'sort'=>$sort, 'limit'=>50,
    'startDate'=>$today->modify('-90 days')->format('Y-m-d'), 'endDate'=>$today->format('Y-m-d')]);
}

function comp_fetch(string $request, string $key): array {
  if (!function_exists('curl_init')) fail(503, 'CompSniper needs server cURL.');
  $ch = curl_init('https://api.compsniper.com/v1/' . $request);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_CONNECTTIMEOUT=>5,
    CURLOPT_TIMEOUT=>20, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$key]]);
  $raw = curl_exec($ch);
  $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
  curl_close($ch);
  $data = is_string($raw) ? json_decode($raw, true) : null;
  if ($code === 404) fail(404, 'Original listing unavailable.');
  if ($code === 429) fail(429, 'CompSniper limit reached. Check usage.');
  if ($code === 401 || $code === 403) fail(502, 'Check the CompSniper key and plan.');
  if ($code !== 200 || !is_array($data)) fail(502, 'CompSniper unavailable. Use Seller Hub.');
  if (strpos($request, 'items/') === 0) {
    if (('items/details?itemId='.($data['itemId'] ?? '')) !== $request) fail(502, 'Listing ID mismatch.');
    return array_intersect_key($data, array_flip(['itemId','title','status','soldDate','condition',
      'sellerNotes','description','images','seller','quantitySold','itemSpecifics']));
  }
  if (($data['source'] ?? '') !== 'ebay_sold_history' || !is_array($data['results'] ?? null))
    fail(502, 'Unexpected Sold History response.');
  return array_intersect_key($data, array_flip(['source','displayCurrency','results','startDate','endDate','hasNextPage']));
}

function comp_lookup(array $in, string $key): array {
  if ($key === '') fail(409, 'A manager needs to save the CompSniper key in Settings.');
  $request = comp_request($in);
  // One shared lock keeps simultaneous registers from paying for the same page.
  $lock = @fopen(data_path('compsniper.lock'), 'c');
  if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) fail(503, 'Another lookup is running. Try again shortly.');
  try {
    $now = time();
    $id = hash('sha256', $request);
    $cache = array_filter(read_json('compsniper-cache.json') ?? [], static function ($v) use ($now) {
      return $v['expires'] > $now;
    });
    if (isset($cache[$id])) return ['cached'=>true, 'data'=>$cache[$id]['data']];
    $day = gmdate('Y-m-d');
    $usage = read_json('compsniper-budget.json');
    $count = ($usage['day'] ?? '') === $day ? $usage['count'] : 0;
    if ($count >= 250) fail(429, 'Shop daily CompSniper test limit reached.');
    write_atomic('compsniper-budget.json', json_encode(['day'=>$day,'count'=>$count+1]));
    $data = comp_fetch($request, $key);
    $cache[$id] = ['expires'=>$now+3600, 'data'=>$data];
    write_atomic('compsniper-cache.json', json_encode(array_slice($cache, -50, null, true), JSON_INVALID_UTF8_SUBSTITUTE));
    return ['cached'=>false, 'data'=>$data];
  } finally {
    fclose($lock);
  }
}
