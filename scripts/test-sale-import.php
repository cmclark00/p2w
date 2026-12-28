<?php
if (PHP_SAPI!=='cli') exit;
require __DIR__.'/../trade-in/sale-import.php';
function expect_import($ok) { if (!$ok) throw new Exception('Unexpected import'); }
$now=time();
$root=sys_get_temp_dir().'/import-'.bin2hex(random_bytes(8));
mkdir($root);
try {
    $sale=['item'=>'128058739352','title'=>'Tekken 4 PS2 Complete','date'=>gmdate('Y-m-d',$now-86400),
        'price'=>5999,'shipping'=>500,'why'=>'Sold price verified · Photo matched'];
    $h=['pcId'=>'5878','condition'=>'CIB · manual missing','game'=>'Tekken 4','platform'=>'Playstation 2',
        'source'=>'eBay sale','at'=>gmdate('c',$now),'sale'=>$sale];
    $other=array_replace($h,['game'=>'Ratchet Deadlocked','pcId'=>'7145','source'=>'CIB · eBay','condition'=>'Loose',
        'sale'=>array_replace($sale,['item'=>'123456789123','title'=>'Ratchet Deadlocked PS2'])]);
    $rows=[$h,$h,$other,['source'=>'Standard-game baseline']+$h];
    foreach (['Accepted offer — price hidden','Sold shown in search — item not checked','Ended','Sold search + units sold — review price'] as $why)
        $rows[]=['sale'=>['why'=>$why]+$sale]+$h;
    $rows[]=['sale'=>['date'=>gmdate('Y-m-d',$now-91*86400)]+$sale]+$h;
    file_put_contents($root.'/floor-history-0000000001.jsonl',implode("\n",array_map('json_encode',$rows)));
    $cache=static function($p) use($sale,$now) {
        if ($p['item']!==$sale['item']) return [];
        expect_import($p['price']==='5499');
        return ['source'=>'browser-helper','id'=>$p['item'],'state'=>'sold','price'=>5499,'title'=>$sale['title'],
            'checkedAt'=>$now,'sellerCountry'=>'United States','locationSource'=>'ebay-located-in',
            'conditionText'=>'Pre-Owned','photos'=>['https://i.ebayimg.com/images/g/abc/s-l1600.jpg']];
    };
    do { $s=sale_import_step($root,$now,$cache,2); } while (!$s['done']);
    expect_import($s['scanned']===9 && $s['candidates']===3 && $s['added']===2 && $s['verified']===1);
    expect_import($s===sale_import_step($root,$now,$cache));
    $read=static function($id) use($root,$now){return sale_book($root,['product'=>$id,'grade'=>'cib'],null,$now)['rows'][0];};
    expect_import($read('5878')['price']===5499 && !$read('7145')['verified']);
    echo "PASS resumable history import, original match, duplicate, age, shipping, condition and exclusion checks\n";
} finally {
    foreach (glob($root.'/verified-sales-v1/*') ?: [] as $path) unlink($path);
    @rmdir($root.'/verified-sales-v1');
    foreach (glob($root.'/*') as $path) unlink($path);
    rmdir($root);
}
