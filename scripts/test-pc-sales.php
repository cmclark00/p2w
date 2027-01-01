<?php
if (PHP_SAPI !== 'cli') exit;
if (!defined('P2W_TRADEIN_PAGE')) define('P2W_TRADEIN_PAGE',true);
require_once __DIR__.'/../trade-in/api.php';
function expect_sales($ok) { if (!$ok) throw new Exception('Unexpected sales result'); }
expect_sales(!pc_connection_probe('products','q','super mario'));
$_GET['test']='1';
expect_sales(pc_connection_probe('products','q','super mario'));
expect_sales(!pc_connection_probe('products','q','cobra kai'));
expect_sales(!pc_connection_probe('product','id','123'));
unset($_GET['test']);
foreach ([401,403,429] as $code) expect_sales(str_contains(pc_api_failure($code),"HTTP $code"));
expect_sales(pc_api_failure(200)===null);
$root=sys_get_temp_dir().'/p2w-sales-'.bin2hex(random_bytes(8));
mkdir($root);

$file=$root.'/cache/sales-v4-11.json';

$html='<div class="completed-auctions-cib"><table>';
foreach ([3,100] as $age) {
  $html.='<tr id="a"><td class="date">'.gmdate('Y-m-d',time()-86400*$age).'</td>'
    .'<td class="title"><a href="https://www.ebay.com/itm/123456789012">Cobra Kai Xbox One</a></td><td class="js-price">$14.99</td></tr>';
}
$good=[200,$html.'</table></div>'];
mkdir($root.'/cache');
try {
  $now=time();
  $snapshot=pc_sales_parse('11',$good[1]);
  file_put_contents($file,json_encode($snapshot));
  expect_sales(pc_saved_sales('11',$root,$now)['sales']['cib'][0]['price']===1499);
  expect_sales(!pc_saved_sales('12',$root,$now));
  expect_sales(!str_contains(file_get_contents(__DIR__.'/../trade-in/api.php'),'pricecharting.com/game/'));
  touch($file,$now-2*86400);
  $backup=pc_saved_sales('11',$root,$now);
  expect_sales(count($backup['sales']['cib'])===1 && isset($backup['salesWarning']));
  // Sales newer than the backup itself and older than 90 days must never be reused.
  touch($file,$now-8*86400);
  expect_sales(!pc_saved_sales('11',$root,$now));
  $snapshot['sales']['cib'][0]['date']=gmdate('Y-m-d',$now-31*86400);
  file_put_contents($file,json_encode($snapshot));
  touch($file,$now-29*86400);
  expect_sales(count(pc_saved_sales('11',$root,$now)['sales']['cib'])===1);
  touch($file,$now-30*86400);
  expect_sales(!pc_saved_sales('11',$root,$now));
  $empty=implode('',array_map(fn($g)=>'<div class="completed-auctions-'.$g.'"><table><tbody></tbody></table></div>', ['used','cib','new']));
  file_put_contents($file,json_encode(pc_sales_parse('11',$empty)));
  touch($file,$now-60);
  expect_sales(pc_saved_sales('11',$root,$now)['confirmedEmpty']);
  touch($file,$now-1801);
  expect_sales(!pc_saved_sales('11',$root,$now));
  expect_sales(empty(pc_sales_parse('11',str_replace('<tbody>','<tbody><tr><td>Unexpected row</td></tr>',$empty))['confirmedEmpty']));
  expect_sales(empty(pc_sales_parse('11','<title>Blocked</title>')['confirmedEmpty']));

  expect_sales(pc_guide_url('https://www.pricecharting.com/price-guide/download?t=example'));
  foreach (['http://www.pricecharting.com/price-guide/download','https://pricecharting.com@other.com/price-guide/download','https://example.com/file.csv','https://www.pricecharting.com/game/11'] as $bad)
    expect_sales(!pc_guide_url($bad));
  expect_sales(pc_guide_cents('$2,024.98')===202498 && pc_guide_cents('3.4')===340 && pc_guide_cents('')===null);
  $csv=tmpfile();
  fwrite($csv,"id,product-name,console-name,upc,loose-price,cib-price,new-price,retail-loose-buy,retail-cib-buy,retail-new-buy,gamestop-price,box-only-price,manual-only-price\n");
  foreach ([['37433','Mario Kart 8 Deluxe','Nintendo Switch','045496590420'],['345','Mario Kart 8 Deluxe [PAL]','PAL Nintendo Switch','000000000001'],['671','Burnout 3 Takedown','Xbox','000000000001']] as $item)
    fputcsv($csv,array_merge($item,['22.04','36.47','40.99','15','21','27','35.12','2','']),',','"','');
  rewind($csv);
  $path=$root.'/guide.sqlite';
  expect_sales(pc_guide_build($csv,$path)===3);
  fclose($csv);
  expect_sales(pc_guide_lookup($path,'product','upc','045496590420')['cib-price']===3647);
  expect_sales(pc_guide_lookup($path,'product','id','37433')['upc']==='045496590420');
  expect_sales(!pc_guide_lookup($path,'product','upc','000000000001'));
  expect_sales(!pc_guide_lookup($path,'product','id','888'));
  expect_sales(count(pc_guide_lookup($path,'products','q','Mario Kart 8 Deluxe')['products'])===2);
  expect_sales(!pc_guide_lookup($path,'products','q','Mario'));
  touch($path,time()-86401);
  clearstatcache();
  expect_sales(!pc_guide_lookup($path,'product','id','37433'));
  echo "PASS archive-only sales, age limits, CSV parsing, price conversion, ambiguous matches and API fallback\n";
} finally {
  foreach (glob($root.'/cache/*') as $f) unlink($f);
  foreach (glob($root.'/*') as $f) if (is_file($f)) unlink($f);
  rmdir($root.'/cache');
  rmdir($root);
}
