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
  if ($q === '' || strlen($q) > 200 || !in_array($sort, ['quantityAscending','lastSoldDescending','ranked'], true))
    fail(400, 'Check the game name and sort order.');
  $today = new DateTimeImmutable('today', new DateTimeZone('America/Los_Angeles'));
  if ($sort === 'ranked') return 'scrape?' . http_build_query(['keyword'=>$q,
    'sortOrder'=>'pricePlusPostageHighest','count'=>240,'bestOfferPrice'=>'true','sold'=>'true','relevance'=>'false']);
  $page = $in['page'] ?? 1;
  if (!is_int($page) || $page < 1 || $page > 3) fail(400, 'Invalid page.');
  $start = $today->modify(($in['backup'] ?? false) === true ? '-3 years' : '-90 days');
  return 'research/sold?' . http_build_query(['keyword'=>$q,'sort'=>$sort,'limit'=>50,
    'page'=>$page,'singleUnitOnly'=>'true','startDate'=>$start->format('Y-m-d'),'endDate'=>$today->format('Y-m-d')]);
}

function comp_fetch(string $request, string $key, ?array &$ranked = null): array {
  if (!function_exists('curl_init')) fail(503, 'CompSniper needs server cURL.');
  $ch = curl_init('https://api.compsniper.com/v1/' . $request);
  curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_CONNECTTIMEOUT=>5,
    CURLOPT_TIMEOUT=>25, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_HTTPHEADER=>['Authorization: Bearer '.$key]]);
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
    return array_intersect_key($data, array_flip(['itemId','title','status','soldDate','condition','price','currency',
      'sellerNotes','description','images','seller','quantitySold','itemSpecifics']));
  }
  if (strpos($request, 'scrape?') === 0) {
    if (!is_array($data['items'] ?? null)) fail(502, 'Unexpected sold listing response.');
    // Private replay copy before any price, currency, edition or grade filters.
    // Keep the listing fields, never HTTP headers, account data or credentials.
    $ranked = ['items'=>array_slice($data['items'],0,240)] + array_intersect_key($data,
      array_flip(['page','totalItems','totalResults','hasNextPage','autoSelectedCategory']));
    $items = [];
    foreach (array_slice($data['items'], 0, 240) as $item) {
      if (($item['listingType'] ?? '') !== 'sold' || ($item['soldCurrency'] ?? '') !== 'USD') continue;
      $items[] = array_intersect_key($item, array_flip(['itemId','title','endedAt','sellerUsername',
        'fullResThumbnailUrl','bestOfferAccepted','acceptedOfferPrice','acceptedOfferPriceCurrency','acceptedOfferPriceStatus',
        'soldPrice','condition','itemLocation','shippingType','shippingPrice','shippingCurrency']));
    }
    return ['items'=>$items];
  }
  if (($data['source'] ?? '') !== 'ebay_sold_history' || !is_array($data['results'] ?? null))
    fail(502, 'Unexpected Sold History response.');
  return array_intersect_key($data, array_flip(['source','displayCurrency','results','startDate','endDate','hasNextPage']));
}

function comp_cache_name(string $request): string {
  return 'comp-v2-' . hash('sha256', (strpos($request, 'scrape?') === 0 ? 'origin-' : (strpos($request, 'items/') === 0 ? 'proof-' : '')) . $request) . '.json';
}

function comp_cached(string $request, ?array &$ranked = null): ?array {
  $entry = read_json(comp_cache_name($request));
  $ranked = is_array($entry['ranked'] ?? null) ? $entry['ranked'] : null;
  return ($entry['expires'] ?? 0) > time() && is_array($entry['data'] ?? null) ? $entry['data'] : null;
}

// Cache housekeeping is best effort and never gates a lookup.
function comp_clean_cache(): void {
  $name = data_path('compsniper-cleanup.lock');
  $lock = @fopen($name, 'c+');
  if (!$lock) return;
  try {
    if (!flock($lock, LOCK_EX | LOCK_NB)) return;
    $day = gmdate('Y-m-d');
    if (fread($lock, 10) === $day) return;
    foreach (glob(data_path('comp-v2-*.json*')) ?: [] as $path) {
      $modified = @filemtime($path);
      if ($modified !== false && $modified < time()-172800) @unlink($path);
    }
    rewind($lock);
    fwrite($lock, $day);
  } finally {
    fclose($lock);
  }
}

function comp_lookup(array $in, string $key, ?callable $fetch = null, ?array &$ranked = null): array {
  if ($key === '') fail(409, 'A manager needs to save the CompSniper key in Settings.');
  $request = comp_request($in);
  $fresh = ($in['fresh'] ?? false) === true;
  $hit = $fresh ? null : comp_cached($request,$ranked);
  if ($hit !== null) return ['cached'=>true, 'data'=>$hit];
  // Lock only this request bucket, so different registers can read different items concurrently.
  $lock = @fopen(data_path('comp-'.substr(hash('sha256',$request),0,2).'.lock'), 'c');
  if (!$lock || !flock($lock, LOCK_EX)) fail(503, 'Could not lock CompSniper lookup.');
  try {
    $hit = $fresh ? null : comp_cached($request,$ranked);
    if ($hit !== null) return ['cached'=>true, 'data'=>$hit];
    comp_clean_cache();
    $ranked = null;
    $data = $fetch ? $fetch($request,$key) : comp_fetch($request,$key,$ranked);
    $ttl = isset($in['itemId']) ? (($data['status'] ?? '') === 'active' ? 3600 : 86400) : 21600;
    $name = comp_cache_name($request);
    write_atomic($name, json_encode(['expires'=>time()+$ttl, 'data'=>$data,'ranked'=>$ranked], JSON_INVALID_UTF8_SUBSTITUTE));
    @unlink(data_path($name.'.bak'));
    return ['cached'=>false, 'data'=>$data];
  } finally {
    fclose($lock);
  }
}
