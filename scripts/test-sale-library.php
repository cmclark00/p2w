<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/../trade-in/sale-library.php';
function check_book($test) { if (!$test) throw new Exception('Unexpected library result'); }
function reject_book($action) { try { $action(); } catch (InvalidArgumentException $e) { return; } throw new Exception('Bad input accepted'); }
$now=time();
$q=['product'=>'5878','grade'=>'cib'];
$dir=sys_get_temp_dir().'/p2w-book-'.bin2hex(random_bytes(8));
$r=['id'=>'128058739352','date'=>gmdate('Y-m-d',$now),'game'=>'Tekken 4','platform'=>'Playstation 2',
    'title'=>'Tekken 4 PS2 Complete','originalTitle'=>'Tekken 4 PS2 Complete','price'=>5499,'shipping'=>0,
    'sellerCountry'=>'United States','source'=>'browser-helper','direct'=>true,'originalPrice'=>5499,
    'originalGrade'=>'Pre-Owned','conditionText'=>'Pre-Owned','state'=>'sold','status'=>'sold',
    'description'=>'<b>Original</b> manual','photos'=>['https://i.ebayimg.com/images/g/abc/s-l1600.jpg','javascript:alert(1)']];
try {
    $save=fn($entry)=>sale_book($dir,$q,$entry,$now);
    $read=fn()=>sale_book($dir,$q,null,$now)['rows'];
    if (($argv[1]??'')==='--replay' && PHP_SAPI==='cli') {
        foreach(json_decode(stream_get_contents(STDIN),true,32,JSON_THROW_ON_ERROR) as $data) $save($data);
        echo json_encode($read(),JSON_THROW_ON_ERROR);
    } else {
    $save($r);$save($r);
    $rows=$read();
    check_book(count(sale_book_catalog($dir,'Tekken cib'))===1 && !sale_book_catalog($dir,'Tekken 5'));
    check_book(count($rows)===1 && $rows[0]['verified'] && count($rows[0]['photos'])===1 && $rows[0]['description']==='Original manual');
    check_book(!sale_book($dir,['product'=>'5878','grade'=>'new'],null,$now)['rows']);
    check_book(!sale_book($dir,['product'=>'5879','grade'=>'cib'],null,$now)['rows']);
    $save(['state'=>'unknown']+$r);
    check_book($read()[0]['verified']);
    foreach ([['units'=>0],['units'=>4],['confirmedUnsold'=>true],['status'=>'active'],['status'=>'ended']] as $change) {
        $save($change+['state'=>'unknown']+$r);
        check_book(!$read()[0]['verified']);
        $save($r);
        check_book($read()[0]['verified']);
    }
    check_book(!sale_clean(['confirmedUnsold'=>true]+$r,$now)['verified']);
    // Search shows the umbrella grade. The reviewed original gives the detail.
    foreach ([['Cobra Kai','Xbox One','Very Good'],['Diddy Kong Racing DS','Nintendo DS','Good']] as [$game,$system,$grade]) {
        $reviewed=['game'=>$game,'platform'=>$system,'title'=>$game,'originalTitle'=>$game,
            'photoMatched'=>true,'descriptionRead'=>true,'originalGrade'=>$grade]+$r;
        check_book(sale_clean($reviewed,$now)['verified']);
        foreach ([['photoMatched'=>false],['photos'=>[]],['descriptionRead'=>false],['source'=>'compsniper'],
            ['originalGrade'=>'Brand New'],['originalGrade'=>'Good - Refurbished'],['conditionText'=>'Like New'],
            ['shipping'=>null],['shippingConflict'=>true],['inferred'=>true],['units'=>2],['state'=>'offer'],
            ['originalPrice'=>5498],['originalTitle'=>'Other game']] as $change)
            check_book(!sale_clean($change+$reviewed,$now)['verified']);
    }
    $save(['price'=>4999,'originalPrice'=>4999]+$r);
    check_book(!$read()[0]['verified'] && $read()[0]['previous']['price']===5499);
    foreach ([['state'=>'ended'],['state'=>'multi-sold'],['state'=>'mismatch'],['inferred'=>true],['shipping'=>null],
        ['shippingConflict'=>true],['units'=>5],['originalTitle'=>'Other game'],['originalPrice'=>6000]] as $bad)
        check_book(!sale_clean($bad+$r,$now)['verified']);
    reject_book(fn()=>sale_book_key(['product'=>'../','grade'=>'cib']));
    reject_book(fn()=>sale_clean(['date'=>'2026-02-31']+$r,$now));
    reject_book(fn()=>sale_clean(['date'=>gmdate('Y-m-d',$now-91*86400)]+$r,$now));
    echo "PASS isolated ledgers, duplicate writes, conflicts, expiration, photo and input validation\n";
    }
} finally {
    foreach (glob($dir.'/verified-sales-v1/*') ?: [] as $file) unlink($file);
    @rmdir($dir.'/verified-sales-v1');@rmdir($dir);
}
