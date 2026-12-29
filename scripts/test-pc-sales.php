<?php
if (PHP_SAPI !== 'cli') exit;
define('P2W_TRADEIN_PAGE',true);
require __DIR__.'/../trade-in/api.php';
function expect_sales($ok) { if (!$ok) throw new Exception('Unexpected sales result'); }
$root=sys_get_temp_dir().'/p2w-sales-'.bin2hex(random_bytes(8));
mkdir($root);
$pause=$root.'/pc-sales-pause.json';
$file=$root.'/cache/sales-v4-11.json';
$calls=0;
$html='<div class="completed-auctions-cib"><table>';
foreach ([3,100] as $age) {
  $html.='<tr id="a"><td class="date">'.gmdate('Y-m-d',time()-86400*$age).'</td>'
    .'<td class="title"><a href="https://www.ebay.com/itm/123456789012">Cobra Kai Xbox One</a></td><td class="js-price">$14.99</td></tr>';
}
$good=[200,$html.'</table></div>'];
$reply=$good;
$get=function($url) use(&$calls,&$reply) {
  expect_sales($url==='https://www.pricecharting.com/game/11');
  $calls++;
  return $reply;
};
$blocked=function($id) use($root,$get) {
  try { pc_sales_read($id,$root,$get); }
  catch (RuntimeException $e) { expect_sales(strpos($e->getMessage(),'blocked')!==false); return; }
  throw new Exception('Expected sales failure');
};
try {
  expect_sales(pc_sales_read('11',$root,$get)['sales']['cib'][0]['price']===1499);
  $reply=[403,''];
  pc_sales_read('11',$root,$get);
  expect_sales($calls===1);
  touch($file,time()-2*86400);
  $backup=pc_sales_read('11',$root,$get);
  expect_sales(count($backup['sales']['cib'])===1 && strpos($backup['salesWarning'],'403')!==false);
  $blocked('12');
  touch($file,time()-8*86400);
  $blocked('11');
  expect_sales($calls===2);
  foreach ([[200,'<title>Just a moment...</title>'],[429,'']] as $reply) {
    $state=json_decode(file_get_contents($pause),true);
    file_put_contents($pause,json_encode(['until'=>1]+$state));
    $blocked('11');
    expect_sales(json_decode(file_get_contents($pause),true)['delay']===2*$state['delay']);
  }
  file_put_contents($pause,'{"until":1}');
  $reply=$good;
  expect_sales(empty(pc_sales_read('11',$root,$get)['salesWarning']) && !file_exists($pause) && $calls===5);
  touch($file,time()-23*3600);
  expect_sales(pc_sales_read('11',$root,$get,$source)['sales']['cib'][0]['price']===1499 && $source==='hit');
  $empty=implode('',array_map(fn($g)=>'<div class="completed-auctions-'.$g.'"><table><tbody></tbody></table></div>', ['used','cib','new']));
  $reply=[200,$empty];
  touch($file,time()-86401);
  expect_sales(pc_sales_read('11',$root,$get,$source)['confirmedEmpty'] && $source==='fetch');
  expect_sales(pc_sales_read('11',$root,$get,$source)['confirmedEmpty'] && $source==='hit' && $calls===6);
  expect_sales(!pc_sales_snapshot($file,time(),true));
  touch($file,time()-1801);
  expect_sales(!pc_sales_snapshot($file,time()));
  expect_sales(empty(pc_sales_parse('11',str_replace('<tbody>','<tbody><tr><td>Unexpected row</td></tr>',$empty))['confirmedEmpty']));
  expect_sales(empty(pc_sales_parse('11','<title>Blocked</title>')['confirmedEmpty']));
  echo "PASS sales cache, shared pause, age limits, challenge handling and recovery\n";
} finally {
  foreach (glob($root.'/cache/*') as $f) unlink($f);
  foreach (glob($root.'/*') as $f) if (is_file($f)) unlink($f);
  rmdir($root.'/cache');
  rmdir($root);
}
