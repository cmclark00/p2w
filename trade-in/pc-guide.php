<?php
// Licensed daily game guide, kept with other private staff data. No public game-page reads.
function pc_guide_url(string $url): bool {
  return strlen($url)<=2048 && !preg_match('/[\x00-\x20\x7f\\\\#]/',$url)
    && preg_match('~^https://(?:www\.)?pricecharting\.com/(?:price-guide/|downloads?/|api/)[a-zA-Z0-9._/-]+(?:\?[^#]+)?$~D',$url)
    && !str_contains($url,'..') && preg_match('~(?:csv|download|price-guide)~i',$url);
}
function pc_guide_text(string $text): string {
  return trim(preg_replace('/[^\pL\pN]+/u',' ',strtolower($text)) ?? '');
}
function pc_guide_cents(string $raw): ?int {
  $raw=trim($raw);
  if ($raw==='') return null;
  if (!preg_match('/^\$?(\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.(\d{1,2}))?$/D',$raw,$m))
    throw new RuntimeException('Unexpected catalog price.');
  return (int)str_replace(',','',$m[1])*100+(int)str_pad($m[2]??'',2,'0');
}
function pc_guide_build($fh,string $path): int {
  $header=fgetcsv($fh,0,',','"','');
  if (!$header) throw new RuntimeException('Empty catalog.');
  $header[0]=ltrim($header[0],"\xef\xbb\xbf");
  $keys=['id','product-name','console-name','upc','loose-price','cib-price','new-price'];
  if (array_diff($keys,$header) || count(array_unique($header))!==count($header))
    throw new RuntimeException('Unexpected catalog columns.');
  $db=new PDO('sqlite:'.$path,null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
  $db->exec('PRAGMA temp_store=FILE; CREATE TABLE games(id INTEGER PRIMARY KEY, title TEXT, platform TEXT, data TEXT); CREATE TABLE codes(code TEXT, game INTEGER, PRIMARY KEY(code,game)) WITHOUT ROWID');
  $db->beginTransaction();
  $game=$db->prepare('INSERT INTO games VALUES(?,?,?,?)');
  $code=$db->prepare('INSERT OR IGNORE INTO codes VALUES(?,?)');
  $count=0;
  $gameSystems=0;
  $prices=['loose-price','cib-price','new-price','graded-price','box-only-price','manual-only-price','gamestop-price','gamestop-trade-price','retail-loose-buy','retail-loose-sell','retail-cib-buy','retail-cib-sell','retail-new-buy','retail-new-sell'];
  $fields=array_flip(array_merge($keys,$prices,['genre','release-date','sales-volume','asin','ean','console-id','epid','region']));
  while (($row=fgetcsv($fh,0,',','"',''))!==false) {
    if ($row===[null]) continue;
    if (count($row)!==count($header)) throw new RuntimeException('Incomplete catalog row.');
    $p=array_intersect_key(array_combine($header,$row),$fields);
    if (!preg_match('/^[1-9]\d{0,9}$/D',$p['id']) || !trim($p['product-name']) || !trim($p['console-name']))
      throw new RuntimeException('Invalid catalog identity.');
    foreach ($prices as $key) if (isset($p[$key])) $p[$key]=pc_guide_cents($p[$key]);
    if (isset($p['sales-volume'])) $p['sales-volume']=(int)str_replace(',','',$p['sales-volume']);
    $game->execute([$p['id'],pc_guide_text($p['product-name']),pc_guide_text($p['console-name']),json_encode($p,JSON_THROW_ON_ERROR)]);
    foreach (preg_split('/[,;\s]+/',$p['upc'].' '.($p['ean']??'')) as $upc) {
      if (preg_match('/^\d{8,14}$/D',$upc)) $code->execute([$upc,$p['id']]);
    }
    if (preg_match('/^(Nintendo Switch|Playstation 2|Xbox 360|Super Nintendo|NES)$/iD',$p['console-name'])) $gameSystems++;
    $count++;
  }
  if (!$gameSystems) throw new RuntimeException('Not a game catalog.');
  if (!feof($fh)) throw new RuntimeException('Incomplete catalog.');
  $db->exec('CREATE INDEX titles ON games(title,platform)');
  $db->commit();
  return $count;
}

function pc_guide_lookup(string $path,string $endpoint,string $param,string $value): ?array {
  $age=time()-(int)@filemtime($path);
  if ($age<0 || $age>=86400 || !is_file($path)) return null;
  try {
    $db=new PDO('sqlite:'.$path,null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA query_only=ON');
    if ($endpoint==='product' && ($param==='id' || $param==='upc')) {
      if (!preg_match('/^\d{1,14}$/D',$value)) return null;
      $q=$db->prepare($param==='id' ? 'SELECT data FROM games WHERE id=?' :
        'SELECT data FROM codes JOIN games ON games.id=codes.game WHERE code=? LIMIT 2');
      $q->execute([$value]);
      $hits=$q->fetchAll(PDO::FETCH_COLUMN);
      if (count($hits)!==1) return null;
      $p=json_decode($hits[0],true,512,JSON_THROW_ON_ERROR);
      // Component, retail and stock data are required by the full calculator.
      foreach (['retail-loose-buy','retail-cib-buy','retail-new-buy','gamestop-price','box-only-price','manual-only-price'] as $key)
        if (!array_key_exists($key,$p)) return null;
      return ['status'=>'success']+$p;
    }
    if ($endpoint!=='products' || $param!=='q') return null;
    $title=pc_guide_text($value);
    if (strlen($title)<3) return null;
    // Only exact title queries use this path. Keep editions in the list and
    // leave fuzzy, title + system and broad searches to the provider.
    $q=$db->prepare('SELECT data,title FROM games WHERE title=? OR (title>=? AND title<?) ORDER BY title,platform,id LIMIT 81');
    $q->execute([$title,$title.' ',$title.'!']);
    $rows=$q->fetchAll(PDO::FETCH_ASSOC);
    if (!$rows || $rows[0]['title']!==$title || count($rows)>80) return null;
    $products=array_map(static fn($r)=>json_decode($r['data'],true,512,JSON_THROW_ON_ERROR),$rows);
    // A single text result can trigger an automatic staff selection.
    if (count($products)===1 && strcasecmp(trim($value),$products[0]['product-name'])!==0) return null;
    usort($products,static fn($a,$b)=>
      (pc_guide_text($b['product-name'])===$title)<=>(pc_guide_text($a['product-name'])===$title)
      ?: ($b['sales-volume']??0)<=>($a['sales-volume']??0));
    return ['status'=>'success','products'=>$products];
  } catch (Throwable $e) { return null; }
}

function pc_guide_status(): array {
  $status=read_json('pc-guide-status.json') ?: [];
  $updated=(int)@filemtime(data_path('pc-guide.sqlite'));
  return ['configured'=>is_file(data_path('pc-guide-link.json')), 'updated'=>$updated,
    'rows'=>$updated ? (int)($status['rows']??0) : 0, 'next'=>(int)($status['next']??0),
    'failed'=>!empty($status['failed'])];
}

function pc_guide_lock() {
  $fh=@fopen(data_path('pc-guide.lock'),'c+');
  if (!$fh || !flock($fh,LOCK_EX|LOCK_NB)) fail(409,'Catalog update in progress. Try again later.');
  return $fh;
}

// Caller holds the guide lock. A removed or changed token invalidates the entire guide.
function pc_guide_clear(): void {
  foreach (['pc-guide-link.json','pc-guide.sqlite','pc-guide-status.json'] as $name) {
    $path=data_path($name);
    if (is_file($path) && !@unlink($path)) fail(500,'Could not remove the previous guide.');
    clearstatcache(true,$path);
  }
}
function pc_guide_configure(string $url): void {
  if ($url!=='' && (!pc_guide_url($url) || empty(config()['token'])))
    fail(400,'Save your API token first and use the HTTPS video game CSV link from PriceCharting.');
  $lock=pc_guide_lock();
  if ($url!=='' && (read_json('pc-guide-link.json')['url']??null)===$url) return;
  pc_guide_clear();
  if ($url!=='') write_atomic('pc-guide-link.json',json_encode(['url'=>$url]));
}

function pc_guide_download(string $url,$fh): void {
  if (!pc_guide_url($url)) throw new RuntimeException('Bad catalog link.');
  $ch=curl_init($url);
  $size=0;
  curl_setopt_array($ch,[CURLOPT_FOLLOWLOCATION=>false,CURLOPT_TIMEOUT=>45,CURLOPT_CONNECTTIMEOUT=>7,
    CURLOPT_USERAGENT=>'P2W-TradeIn/1.0', CURLOPT_ENCODING=>'',
    CURLOPT_WRITEFUNCTION=>static function($ch,$chunk) use($fh,&$size){
      $size+=strlen($chunk);
      return $size>180*1024*1024 ? 0 : fwrite($fh,$chunk);
    }]);
  if (!curl_exec($ch) || curl_getinfo($ch,CURLINFO_HTTP_CODE)!==200)
    throw new RuntimeException('Catalog download failed.');
  rewind($fh);
}

function pc_guide_sync(): array {
  $lock=pc_guide_lock();
  $status=pc_guide_status();
  $now=time();
  if (!$status['configured'] || $status['next']>$now || empty(config()['token'])) return $status;
  // Persist the attempt before any network work, including across link changes.
  $attempt=data_path('pc-guide-attempt');
  if (@filemtime($attempt)>$now-605) return ['next'=>filemtime($attempt)+605]+$status;
  if (!touch($attempt)) fail(500,'Cannot schedule the daily catalog.');
  $state=['rows'=>$status['rows'],'next'=>$now+3600,'failed'=>true];
  write_atomic('pc-guide-status.json',json_encode($state));
  $temp=data_path('pc-guide-building.sqlite');
  try {
    @set_time_limit(150);
    ignore_user_abort(true);
    if (is_file($temp)) unlink($temp);
    $fh=tmpfile();
    pc_guide_download(read_json('pc-guide-link.json')['url']??'',$fh);
    $count=pc_guide_build($fh,$temp);
    if ($count<max(1000,$status['rows']*0.8)) throw new RuntimeException('Incomplete catalog.');
    @chmod($temp,0600);
    if (!rename($temp,data_path('pc-guide.sqlite'))) throw new RuntimeException('Publish failed.');
    $state=['rows'=>$count,'next'=>time()+86400,'failed'=>false];
    write_atomic('pc-guide-status.json',json_encode($state));
  } catch (Throwable $e) {
    // A provider error can include the original private URL. Never return or log it.
  } finally {
    if (isset($fh) && is_resource($fh)) fclose($fh);
    if (is_file($temp)) @unlink($temp);
  }
  clearstatcache();
  return pc_guide_status();
}
