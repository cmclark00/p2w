<?php
declare(strict_types=1);

// One compressed JSON line per event. Daily/size rotation limits private
// storage to 64 x 2 MiB. No replay data participates in production pricing.
function replay_fields(array $in,array $names): array {
    $out=[];
    foreach ($names as $name) {
        $value=$in[$name] ?? null;
        if (is_string($value)) $out[$name]=substr($value,0,600);
        elseif (is_int($value) || is_bool($value)) $out[$name]=$value;
    }
    return $out;
}
function replay_scope(array $in): array {
    $scope=replay_fields($in,['scan','product','standardOf','game','platform','grade','manualMissing','pc','gs','amazon','version']);
    $parent=(string)($scope['standardOf'] ?? '');
    $product=(string)($scope['product'] ?? '');
    // Until catalog discovery finishes the standard comparison has a
    // temporary ID. It must point to the selected edition in this scan.
    if (!preg_match('/^[a-zA-Z0-9-]{12,64}$/D',(string)($scope['scan'] ?? ''))
        || (isset($scope['standardOf']) && !preg_match('/^\d{1,15}$/D',$parent))
        || (!preg_match('/^\d{1,15}$/D',$product) && !($parent!=='' && $product==='standard:'.$parent))
        || !in_array($scope['grade'] ?? null,['new','cib','loose'],true)) throw new InvalidArgumentException();
    return $scope;
}
function replay_check(array $in): array {
    $kind=$in['kind'] ?? '';
    if ($kind==='reuse') {
        $scope=replay_scope($in['scope'] ?? []);
        $request=replay_fields($in['request'] ?? [],['keyword','sort','page','backup']);
        if (!isset($scope['standardOf']) || !is_string($request['keyword'] ?? null)
            || !in_array($request['sort'] ?? null,['ranked','lastSoldDescending','quantityAscending'],true)) throw new InvalidArgumentException();
        return ['kind'=>'reuse','scope'=>$scope,'request'=>$request];
    }
    if (!in_array($kind,['helper','review'],true)) throw new InvalidArgumentException();
    $card=replay_fields($in['card'] ?? [],['id','date','title','price','shipping','conditionText','compSeller','sellerCountry','checkHighPair']);
    if (!preg_match('/^\d{9,15}$/D',(string)($card['id'] ?? ''))) throw new InvalidArgumentException();
    $v=$in['result'] ?? [];
    $result=replay_fields($v,['source','id','state','reason','statusText','conditionText','price','title',
        'serviceError','paused','confirmedUnsold','unitsSold','sellerCountry','locationSource','checkedAt',
        'photoMatched','photoIssue','descriptionRead','aiNote','inferredStatus','textSupport','sharedOriginal',
        'detailStatus','detailPrice','detailUnits','shipping','looseCartridge','needsComparable']);
    // Missing on older helpers. An unknown read is not proof of a tab opening.
    if ($kind==='helper' && in_array($v['helperRead'] ?? null,['opened','cached','joined','failed'],true))
        $result['helperRead']=$v['helperRead'];
    if ($kind==='review' && ($result['state']??null)==='unknown') {
        if (($v['skipped']??false)===true) $result['skipped']=true;
        if (($in['manual']??false)===true && ($v['retainedPrevious']??false)===true)
            $result['retainedPrevious']=true;
    }
    foreach (array_slice($v['photos'] ?? [],0,10) as $url) {
        if (is_string($url) && preg_match('~^https://i\.ebayimg\.com/images/g/[a-zA-Z0-9_\x7e-]{1,160}/s-l\d{2,4}\.(?:jpe?g|png|webp)$~iD',$url))
            $result['photos'][]=$url;
    }
    if (is_string($v['savedDescription'] ?? null)) $result['description']=substr(strip_tags($v['savedDescription']),0,12000);
    return ['kind'=>$kind,'scope'=>replay_scope($in['scope'] ?? []),'card'=>$card,'result'=>$result,
        'manual'=>($in['manual'] ?? false)===true,'retry'=>($in['retry'] ?? false)===true];
}
function replay_search(array $in,array $reply,?array $ranked): array {
    return ['kind'=>'search','scope'=>replay_scope($in['replay']),
        'request'=>replay_fields($in,['keyword','sort','page','backup','fresh']),
        'cached'=>$reply['cached'],'rawRanked'=>$ranked!==null,'data'=>$ranked ?? $reply['data']];
}
function replay_append(string $root,array $record): void {
    $dir=$root.'/floor-replays';
    if (!is_dir($dir) && !@mkdir($dir,0700,true) && !is_dir($dir)) throw new RuntimeException();
    $line=json_encode(['at'=>gmdate('c')]+$record,JSON_THROW_ON_ERROR|JSON_INVALID_UTF8_SUBSTITUTE|JSON_UNESCAPED_SLASHES);
    $chunk=gzencode($line."\n",3);
    $max=2097152;
    if (!$chunk || strlen($chunk)>$max) throw new RuntimeException();
    $lock=fopen($dir.'/write.lock','c');
    if (!$lock || !flock($lock,LOCK_EX)) throw new RuntimeException();
    try {
        $files=glob($dir.'/*.jsonl.gz');
        if ($files===false) throw new RuntimeException();
        sort($files,SORT_STRING);
        $path=end($files);
        $day=gmdate('Ymd');
        if (!$path || substr(basename($path),0,8)!==$day || filesize($path)+strlen($chunk)>$max) {
            $seq=$path && substr(basename($path),0,8)===$day ? (int)substr(basename($path),9,6)+1 : 1;
            $path=sprintf('%s/%s-%06d.jsonl.gz',$dir,$day,$seq);
            $files[]=$path;
        }
        if (file_put_contents($path,$chunk,FILE_APPEND|LOCK_EX)!==strlen($chunk)) throw new RuntimeException();
        $cutoff=gmdate('Ymd',time()-90*86400);
        while (count($files)>64 || substr(basename($files[0]),0,8)<$cutoff) {
            if (!unlink(array_shift($files))) throw new RuntimeException();
        }
    } finally { fclose($lock); }
}
function replay_download(string $root): void {
    header('Content-Type: application/gzip');
    header('Content-Disposition: attachment; filename="play2win-sales-'.gmdate('Y-m-d').'.jsonl.gz"');
    $sent=false;
    foreach (glob($root.'/floor-replays/*.jsonl.gz') ?: [] as $path) {
        if (substr(basename($path),0,8)<gmdate('Ymd',time()-90*86400)) continue;
        $fh=@fopen($path,'rb');
        if (!$fh) continue;
        if (flock($fh,LOCK_SH)) {
            $chunk=stream_get_contents($fh);
            flock($fh,LOCK_UN);
            if ($chunk) { echo $chunk; $sent=true; }
        }
        fclose($fh);
    }
    if (!$sent) echo gzencode('');
    exit;
}
