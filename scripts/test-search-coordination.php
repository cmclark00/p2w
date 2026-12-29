<?php
if (PHP_SAPI!=='cli') exit;
$dir=sys_get_temp_dir().'/p2w-coord-'.bin2hex(random_bytes(6));
mkdir($dir);
putenv("P2W_TRADEIN_DATA=$dir");
define('P2W_TRADEIN_PAGE',true);
require __DIR__.'/../trade-in/api.php';
require_once __DIR__.'/../trade-in/ebay-sales-cache.php';
require_once __DIR__.'/../trade-in/ebay-cache-upstream.php';
function verify_coord($test) { if (!$test) throw new Exception('Unexpected coordination state'); }
try {
  $p=['query'=>'Mario Kart 8 Deluxe Nintendo Switch [NA]','id'=>'37433','condition'=>'cib'];
  $first=ebay_scan_lease($p,'claim');
  verify_coord(strlen($first['owner'])===32 && ebay_scan_lease($p,'claim')===['busy'=>true]);
  verify_coord(isset(ebay_scan_lease(['condition'=>'new']+$p,'claim')['owner']));
  ebay_scan_lease($p,'release','another-register');
  verify_coord(ebay_scan_lease($p,'wait')['busy']);
  ebay_scan_lease($p,'release',$first['owner']);
  verify_coord(!ebay_scan_lease($p,'wait')['busy']);
  ebay_coord(ebay_sales_cache_key($p),fn($old,$now)=>[['until'=>$now-1,'owner'=>'lost'],null]);
  verify_coord(isset(ebay_scan_lease($p,'claim')['owner']));
  $item=['item'=>'267803720812','price'=>'8491','date'=>'2026-10-07'];
  $card=['title'=>'Mario Kart 8 Deluxe','conditionText'=>'Pre-Owned'];
  $pause=ebay_read_pause($item,$card);
  verify_coord($pause['until']<=time()+300 && $pause['until']>time());
  verify_coord(ebay_read_pause($item,$card)===$pause && ebay_read_pause($item)===$pause);
  verify_coord(!ebay_read_pause(['price'=>'8490']+$item) && !ebay_read_pause(['date'=>'2026-10-08']+$item));
  ebay_read_pause($item,[]);
  verify_coord(!ebay_read_pause($item));
  verify_coord(ebay_search_pair($p)[0]===503);
  echo "PASS register lease isolation, abandoned reads, cooldowns and missing tunnel\n";
} finally {
  foreach (glob($dir.'/*') as $file) if (is_file($file)) unlink($file);
  rmdir($dir);
}
