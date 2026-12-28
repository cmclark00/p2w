<?php
declare(strict_types=1);
require_once __DIR__.'/sale-library.php';
require_once __DIR__.'/compsniper.php';

// Read the selected sale only. Higher exclusions and standard-edition baselines
// are not evidence for the requested product. Receipts store delivered cents.
function sale_import_receipt(array $h, int $now): ?array {
    $s=$h['sale'] ?? null;
    if (!is_array($s) || !in_array($h['source'] ?? '', ['eBay','eBay sale','PriceCharting sale','CIB · eBay','CIB · eBay sale','CIB · PriceCharting sale'],true)
        || !preg_match('/^Sold price verified(?: · |$)/D',$s['why'] ?? '')) return null;
    $grade=strpos($h['source'],'CIB · ')===0 ? 'cib' : strtolower(explode(' · ',$h['condition'] ?? '')[0]);
    $q=['product'=>$h['pcId'] ?? '', 'grade'=>$grade];
    $ship=$s['shipping'] ?? null;
    if (!is_int($s['price'] ?? null) || ($ship!==null && !is_int($ship))) return null;
    $at=strtotime($h['at'] ?? '');
    if (!$at || $at>$now) return null;
    try {
        sale_book_key($q);
        $r=sale_clean(['id'=>$s['item'] ?? '', 'date'=>$s['date'] ?? '', 'title'=>$s['title'] ?? '',
            'price'=>$s['price']-($ship ?? 0),'shipping'=>$ship,'game'=>$h['game'] ?? '',
            'platform'=>$h['platform'] ?? '', 'source'=>'history','state'=>'unknown',
            'note'=>$s['why'].' · Previous floor decision '.gmdate('Y-m-d',$at).' · Reference only'], $now);
    } catch (InvalidArgumentException $e) { return null; }
    if ($r['date']>gmdate('Y-m-d',$at+86400)) return null;
    return [$q,$r,$at];
}

function sale_import_one(string $root,array $h,int $now,callable $cache,array &$stats): void {
    $match=sale_import_receipt($h,$now);
    if (!$match) return;
    [$q,$r,$at]=$match;
    $stats['candidates']++;
    $id=$r['id'];
    foreach (sale_book($root,$q,null,$now)['rows'] as $old) if ($old['id']===$id) return;
    // Local disk only. Never call comp_lookup, even on a miss.
    $path=$root.'/'.comp_cache_name('items/details?itemId='.$id);
    $d=is_file($path) ? (json_decode((string)file_get_contents($path),true)['data'] ?? null) : null;
    if ($d && ($d['itemId'] ?? '')===$id && ($d['title'] ?? '')===$r['title']
        && ($d['status'] ?? '')==='sold' && ($d['currency'] ?? '')==='USD'
        && substr($d['soldDate'] ?? '',0,10)===$r['date'] && ($d['quantitySold'] ?? 1)===1
        && is_numeric($d['price'] ?? null) && (int)round((float)$d['price']*100)===$r['price']) {
        $r['photos']=$d['images'] ?? [];
        $r['description']=implode("\n",array_filter([$d['sellerNotes'] ?? '',$d['description'] ?? ''],'is_string'));
        $r['conditionText']=$d['condition'] ?? '';
        $r['seller']=$d['seller'] ?? '';
        $r['status']='sold';
    }
    // A matching helper original is retained for 24 hours. A receipt alone
    // cannot prove condition, location or that a sold verdict wasn't inferred.
    if (!$d && $at>$now-86400 && $r['shipping']!==null && $stats['cacheErrors']<3) {
        $o=$cache(['item'=>$id,'price'=>(string)$r['price'],'date'=>$r['date']]);
        if ($o===null) $stats['cacheErrors']++;
        if (($o['state'] ?? '')==='sold' && ($o['id'] ?? '')===$id && ($o['source'] ?? '')==='browser-helper'
            && ($o['price'] ?? null)===$r['price'] && ($o['title'] ?? '')===$r['title']
            && ($o['checkedAt'] ?? 0)>$now-86400 && $o['checkedAt']<=$now) {
            $r['photos']=$o['photos'] ?? [];
            $r['conditionText']=$o['conditionText'] ?? '';
            $r['status']='sold';
            if (($o['locationSource'] ?? '')==='ebay-located-in') $r['sellerCountry']=$o['sellerCountry'] ?? '';
            if ($r['conditionText'] && $r['sellerCountry'] && $r['photos'] && $h['sale']['why']==='Sold price verified · Photo matched'
                && in_array($h['source'],['eBay','eBay sale','CIB · eBay','CIB · eBay sale'],true)) {
                $r=array_replace($r,['state'=>'sold','source'=>'browser-helper','direct'=>true,'photoMatched'=>true,
                    'originalTitle'=>$r['title'],'originalPrice'=>$r['price'],'originalGrade'=>$r['conditionText'],
                    'note'=>'Previous photo match and matching cached original']);
            }
        }
    }
    $result=sale_book($root,$q,$r,$now,true);
    if ($result['saved']) {
        $stats['added']++;
        if ($result['verified']) $stats['verified']++;
        if ($r['photos'] || $r['description']) $stats['details']++;
    }
}

// One fixed snapshot across registers. Store offsets, never a second copy of staff history.
function sale_import_step(string $root,int $now,callable $cache,int $limit=150): array {
    $file=$root.'/sale-import-v1.json';
    $lock=fopen($file.'.lock','c');
    if (!$lock || !flock($lock,LOCK_EX)) throw new RuntimeException();
    try {
        if (is_file($file)) $p=json_decode((string)file_get_contents($file),true,32,JSON_THROW_ON_ERROR);
        else {
            $p=['files'=>[],'stats'=>['scanned'=>0,'candidates'=>0,'added'=>0,'verified'=>0,'details'=>0,'cacheErrors'=>0,'done'=>false]];
            $guard=fopen($root.'/floor-history.lock','c');
            if (!$guard || !flock($guard,LOCK_SH)) throw new RuntimeException();
            try {
                $paths=glob($root.'/floor-history-*.jsonl');
                if ($paths===false) throw new RuntimeException();
                rsort($paths,SORT_STRING);
                foreach ($paths as $path) $p['files'][]=['name'=>basename($path),'size'=>filesize($path),'index'=>0];
            } finally { fclose($guard); }
        }
        $stats=&$p['stats'];
        if ($stats['done']) return $stats;
        $start=microtime(true);
        while ($p['files'] && $limit>0 && microtime(true)-$start<3) {
            $f=$p['files'][0];
            $raw=$f['size'] ? file_get_contents($root.'/'.$f['name'],false,null,0,$f['size']) : '';
            if ($raw===false || strlen($raw)!==$f['size']) throw new RuntimeException();
            $lines=explode("\n",rtrim($raw,"\r\n"));
            while ($f['index']<count($lines) && $limit>0 && microtime(true)-$start<3) {
                $h=json_decode($lines[count($lines)-1-$f['index']++],true);
                if (is_array($h)) {
                    sale_import_one($root,$h,$now,$cache,$stats);
                    $stats['scanned']++;
                }
                $limit--;
            }
            if ($f['index']>=count($lines)) array_shift($p['files']);
            else $p['files'][0]=$f;
        }
        $stats['done']=!$p['files'];
        $json=json_encode($p,JSON_THROW_ON_ERROR);
        if (file_put_contents($file.'.tmp',$json)!==strlen($json) || !rename($file.'.tmp',$file)) throw new RuntimeException();
        return $stats;
    } finally { fclose($lock); }
}
