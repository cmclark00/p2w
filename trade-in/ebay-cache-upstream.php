<?php
// The browser uses the normal staff API. Only this server sees the upstream credential.
function ebay_sales_cache_upstream(string $method, array $query, bool $original = false): void {
  [$status,$data] = ebay_cache_exchange($method,$query,$original);
  if ($status===200 && $original) {
    if ($method==='GET' && empty($data['item'])) {
      $pause=ebay_read_pause($query);
      if ($pause) $data['unreadable']=$pause;
    } elseif ($method==='POST') ebay_read_pause($query,[]);
  }
  respond($status,$data);
}
function ebay_cache_exchange(string $method, array $query, bool $original, ?array &$parallel=null): array {
  $config = read_json('ebay-cache-upstream.json');
  $url = $config['url'] ?? '';
  $token = $config['token'] ?? '';
  $parts = is_string($url) && filter_var($url, FILTER_VALIDATE_URL) ? parse_url($url) : false;
  if (!$parts || ($parts['scheme'] ?? '') !== 'https' || ($parts['path'] ?? '') !== '/cache'
    || isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])
    || !is_string($token) || !preg_match('/^[a-f0-9]{64}$/D', $token)) {
    return [503,['status'=>'error','error-message'=>'Shared eBay cache is unavailable.']];
  }
  $params = array_intersect_key($query, array_flip($original ? ['item', 'date', 'price'] : ['id', 'query', 'condition']));
  if ($original) ebay_item_cache_file($params);
  else ebay_sales_cache_key($params);
  $url .= '?' . http_build_query($params, '', '&', PHP_QUERY_RFC3986);
  $body = $method === 'POST' ? ebay_sales_cache_body() : '';
  if ($original && $method === 'POST') {
    $input = json_decode($body, true);
    if (!is_array($input)) fail(400, 'Expected an original listing.');
    $body = json_encode(ebay_item_cache_normalize($params, $input, time()), JSON_UNESCAPED_SLASHES);
  }
  $headers = ["Authorization: Bearer $token", 'Content-Type: application/json', 'Accept: application/json'];
  $responseLimit = EBAY_SALES_MAX_BYTES + 8192;
  if (function_exists('curl_init')) {
    $ch = curl_init($url);
    $raw = '';
    curl_setopt_array($ch, [
      CURLOPT_CUSTOMREQUEST => $method,
      CURLOPT_HTTPHEADER => $headers,
      CURLOPT_CONNECTTIMEOUT_MS => 2000,
      CURLOPT_TIMEOUT_MS => 3200,
      CURLOPT_FOLLOWLOCATION => false,
      CURLOPT_WRITEFUNCTION => static function ($ch, string $chunk) use (&$raw, $responseLimit): int {
        if (strlen($raw) + strlen($chunk) > $responseLimit) return 0;
        $raw .= $chunk;
        return strlen($chunk);
      },
    ]);
    if ($method === 'POST') curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
    if ($parallel!==null) {
      $parallel[]=[$ch,static function() use ($ch,&$raw,$params,$method,$original) {
        $status=curl_errno($ch) ? 0 : (int)curl_getinfo($ch,CURLINFO_HTTP_CODE);
        return ebay_cache_response($status,$raw,$params,$method,$original);
      }];
      return [];
    }
    $status = curl_exec($ch) ? (int)curl_getinfo($ch, CURLINFO_HTTP_CODE) : 0;
  } else {
    $context = stream_context_create(['http' => [
      'method' => $method, 'timeout' => 3.2, 'ignore_errors' => true, 'follow_location' => 0,
      'header' => implode("\r\n", [...$headers, 'Connection: close']),
      'content' => $body,
    ]]);
    $raw = @file_get_contents($url, false, $context, 0, $responseLimit);
    $received = function_exists('http_get_last_response_headers') ? http_get_last_response_headers() : ($http_response_header ?? []);
    $status = preg_match('#^HTTP/\S+\s+(\d{3})\b#', $received[0] ?? '', $match) ? (int)$match[1] : 0;
    if ($raw === false) $status = 0;
  }
  return ebay_cache_response($status,$raw,$params,$method,$original);
}
function ebay_cache_response(int $status,$raw,array $params,string $method,bool $original): array {
  $data = json_decode((string)$raw, true);
  if (!in_array($status, [200, 400, 409, 413], true) || !is_array($data)) return [503,['status'=>'error','error-message'=>'Shared eBay cache is unavailable.']];
  if (!$original && $method === 'GET' && $status === 200 && is_int($data['now'] ?? null)) {
    $data['fresh'] = ebay_sales_cache_fresh($params, $data['entry'] ?? null, $data['now']);
  }
  return [$status,$data];
}

// Short-lived coordination only. Keep bounded, private buckets on the website.
// Never hold a file lock across network requests or accept a client-supplied TTL.
function ebay_coord(string $key, callable $change) {
  $file=data_path('ebay-coord-'.substr($key,0,2).'.json');
  $f=@fopen($file,'c+');
  if (!$f) return null;
  try {
    if (!flock($f,LOCK_EX)) return null;
    $now=time();
    $rows=json_decode(stream_get_contents($f),true);
    $rows=is_array($rows) ? array_filter($rows,fn($r)=>($r['until']??0)>$now) : [];
    $before=$rows[$key]??null;
    [$row,$answer]=$change($before,$now);
    if ($before!==$row) {
      unset($rows[$key]);
      if ($row) $rows[$key]=$row;
      $json=json_encode(array_slice($rows,-64,null,true));
      if ($json===false || !ftruncate($f,0) || !rewind($f) || fwrite($f,$json)!==strlen($json)) return null;
    }
    return $answer;
  } finally { fclose($f); }
}

function ebay_read_pause(array $params, ?array $input=null): ?array {
  $key=hash('sha256','item:'.ebay_item_cache_file($params));
  return ebay_coord($key,static function($old,$now) use($input) {
    if ($input===null) return [$old,$old];
    if (!$input) return [null,null];
    $title=$input['title']??null;
    $grade=$input['conditionText']??null;
    if (!is_string($title) || !trim($title) || strlen($title)>1800 ||
        !is_string($grade) || strlen($grade)>400) return [$old,null];
    if ($old && $old['title']===$title && $old['conditionText']===$grade) return [$old,$old];
    $row=['title'=>$title,'conditionText'=>$grade,'until'=>$now+300];
    return [$row,$row];
  });
}

function ebay_scan_lease(array $params,string $mode,string $owner=''): ?array {
  $key=ebay_sales_cache_key($params);
  return ebay_coord($key,static function($old,$now) use($mode,$owner) {
    if ($mode==='release' && $old && hash_equals($old['owner'],$owner)) return [null,[]];
    if (!$old && $mode==='claim') {
      $row=['until'=>$now+20,'owner'=>bin2hex(random_bytes(16))];
      return [$row,['owner'=>$row['owner']]];
    }
    return [$old,['busy'=>(bool)$old]];
  });
}

// Fetch both independent revisions under one browser deadline. Never serve
// just one side after an outage, since the other snapshot might be newer.
function ebay_search_pair(array $params): array {
  ebay_sales_cache_key($params);
  $review=$params;
  $review['query']='[unreadable cards] '.$params['query'];
  $jobs=[];
  foreach ([$params,$review] as $q) {
    $error=ebay_cache_exchange('GET',$q,false,$jobs);
    if ($error) return $error;
  }
  $multi=curl_multi_init();
  try {
    foreach ($jobs as [$ch]) curl_multi_add_handle($multi,$ch);
    do {
      $code=curl_multi_exec($multi,$running);
      if ($running && $code===CURLM_OK && curl_multi_select($multi,0.2)===-1) usleep(1000);
    } while ($running && $code===CURLM_OK);
    $pair=[];
    foreach ($jobs as [$ch,$read]) {
      [$status,$data]=$read();
      if ($code!==CURLM_OK || $status!==200 || !is_int($data['now']??null)) return [503,['status'=>'error','error-message'=>'Shared eBay cache is unavailable.']];
      $pair[]=$data;
    }
  } finally {
    foreach ($jobs as [$ch]) curl_multi_remove_handle($multi,$ch);
    curl_multi_close($multi);
  }
  [$clean,$partial]=$pair;
  $latest=($partial['entry']['checkedAt']??0)>=($clean['entry']['checkedAt']??0) ? $partial : $clean;
  $lease=empty($latest['fresh']) && ($params['join']??'')==='1' ? ebay_scan_lease($params,'claim') : null;
  return [200,['clean'=>$clean,'review'=>$partial,'lease'=>$lease]];
}
