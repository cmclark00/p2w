<?php
declare(strict_types=1);
if (PHP_SAPI!=='cli') exit;
require __DIR__.'/../trade-in/floor-replay.php';
require __DIR__.'/../trade-in/compsniper.php';
function expect_replay($ok) { if (!$ok) throw new RuntimeException('Replay assertion failed'); }
function read_json($name) { global $cached; return $cached; }
$dir=sys_get_temp_dir().'/p2w-replay-'.bin2hex(random_bytes(6));
mkdir($dir);
try {
    $scope=['scan'=>'example-scan-123','product'=>'1234','game'=>'Tekken 4','platform'=>'Playstation 2','grade'=>'cib','staff'=>'never'];
    $in=['keyword'=>'Tekken 4 PS2','sort'=>'ranked','replay'=>$scope,'token'=>'never'];
    $standard=['product'=>'standard:53742','standardOf'=>'53742','game'=>'Fallout 76','platform'=>'Xbox One']+$scope;
    $reuse=replay_check(['kind'=>'reuse','scope'=>$standard,'request'=>['keyword'=>'Fallout 76 Xbox One','sort'=>'ranked','secret'=>'never']]);
    expect_replay($reuse['scope']['standardOf']==='53742' && !isset($reuse['request']['secret']));
    expect_replay(replay_scope(['product'=>'53741']+$standard)['product']==='53741');
    foreach([['product'=>'standard:53743']+$standard,['product'=>'standard:53742']+$scope,['standardOf'=>'invalid']+$standard] as $invalid) {
        try { replay_scope($invalid); throw new RuntimeException('Invalid scope accepted'); }
        catch (InvalidArgumentException $e) {}
    }
    $raw=['items'=>array_map(fn($n)=>['itemId'=>(string)(123456789000+$n),'title'=>'Title '.$n,'listingType'=>'sold'],range(0,239))];
    $cached=['expires'=>time()+100,'data'=>['items'=>[]],'ranked'=>$raw];
    $ranked=null;
    $out=comp_lookup($in,'mock',function(){throw new Exception('Unexpected lookup');},$ranked);
    expect_replay($out['cached'] && !isset($out['ranked']) && $ranked===$raw);
    replay_append($dir,replay_search($in,$out,$ranked));
    foreach (['opened','cached','joined','failed','never',null] as $mode) {
        $event=['scope'=>$scope,'card'=>['id'=>'123456789239'],'result'=>['helperRead'=>$mode]];
        $helper=replay_check(['kind'=>'helper']+$event);
        expect_replay(($helper['result']['helperRead'] ?? null)===($mode==='never'?null:$mode));
        expect_replay(!isset(replay_check(['kind'=>'review']+$event)['result']['helperRead']));
    }
    foreach (['helper','review'] as $kind) foreach ([true,false] as $manual) {
        $event=['kind'=>$kind,'manual'=>$manual,'scope'=>$scope,'card'=>['id'=>'123456789239']];
        $v=['state'=>'unknown','skipped'=>true,'retainedPrevious'=>true];
        $outcome=replay_check($event+['result'=>$v])['result'];
        expect_replay(isset($outcome['skipped'])===($kind==='review'));
        expect_replay(isset($outcome['retainedPrevious'])===($kind==='review' && $manual));
        $v['state']='sold';
        $sold=replay_check($event+['result'=>$v])['result'];
        expect_replay(!isset($sold['skipped']) && !isset($sold['retainedPrevious']));
    }
    foreach (['helper','review'] as $kind) replay_append($dir,replay_check(['kind'=>$kind,'scope'=>$scope,
        'card'=>['id'=>'123456789239','shipping'=>656,'price'=>2500],
        'result'=>['state'=>$kind==='helper'?'unknown':'sold','photos'=>['https://i.ebayimg.com/images/g/test/s-l1600.jpg','never'],
          'cookie'=>'never','savedDescription'=>'<b>Original</b>']]));
    $path=glob($dir.'/floor-replays/*.jsonl.gz')[0];
    $stream=gzopen($path,'rb');
    $lines=[];
    while (($line=gzgets($stream,4000000))!==false) $lines[]=$line;
    gzclose($stream);
    expect_replay(count($lines)===3 && strpos(implode('',$lines),'never')===false);
    $records=array_map(fn($s)=>json_decode($s,true),$lines);
    expect_replay(count($records[0]['data']['items'])===240 && $records[0]['scope']===$records[1]['scope']);
    expect_replay($records[1]['result']['state']==='unknown' && $records[2]['result']['state']==='sold');
    expect_replay($records[1]['result']['description']==='Original' && count($records[1]['result']['photos'])===1);
    echo "PASS complete ranked cache, compressed replay, private field filtering and event separation\n";
} finally {
    foreach(glob($dir.'/floor-replays/*') ?: [] as $path) unlink($path);
    @rmdir($dir.'/floor-replays');
    rmdir($dir);
}
