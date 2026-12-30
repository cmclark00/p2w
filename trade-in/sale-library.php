<?php
declare(strict_types=1);

// Private staff database, one bounded, atomically updated ledger per catalog
// product and grade. No marketplace requests, user paths or executable HTML.
function sale_book_key(array $q): string {
    $id = $q['product'] ?? '';
    $grade = $q['grade'] ?? '';
    if (!is_string($id) || !preg_match('/^[1-9]\d{0,14}$/D', $id)
        || !in_array($grade, ['loose','cib','new'], true)) throw new InvalidArgumentException();
    return $id.'-'.$grade;
}
function sale_text($v, int $limit = 500): string {
    if (!is_string($v)) return '';
    $plain = trim(preg_replace('/[\x00-\x08\x0b-\x1f\x7f]/', ' ', strip_tags($v)));
    return preg_match('/^.{0,'.$limit.'}/us', $plain, $m) ? $m[0] : '';
}
function sale_clean(array $in, int $now): array {
    $item = $in['id'] ?? '';
    $date = $in['date'] ?? '';
    $amount = $in['price'] ?? null;
    $ship = $in['shipping'] ?? null;
    $state = $in['state'] ?? '';
    if (!is_string($item) || !preg_match('/^\d{9,15}$/D',$item) || !is_string($date)
        || !preg_match('/^\d{4}-\d\d-\d\d$/D',$date) || gmdate('Y-m-d',(int)strtotime($date.' UTC')) !== $date
        || $date < gmdate('Y-m-d',$now-90*86400) || $date > gmdate('Y-m-d',$now)
        || !is_int($amount) || $amount < 1 || $amount >= 100000000
        || ($ship !== null && (!is_int($ship) || $ship<0 || $ship>10000000))
        || !in_array($state,['sold','multi-sold','ended','offer','price','location','mismatch','photo-unclear','unknown','changed'],true))
        throw new InvalidArgumentException();
    $row = ['id'=>$item,'date'=>$date,'price'=>$amount,'shipping'=>$ship,'state'=>$state,'at'=>$now];
    foreach (['game','platform','title','conditionText','sellerCountry','note','source','originalTitle','originalGrade','status','seller'] as $k)
        $row[$k] = sale_text($in[$k] ?? '');
    if (!$row['game'] || !$row['platform'] || !$row['title']) throw new InvalidArgumentException();
    foreach (['units','advertised','originalPrice'] as $k) {
        $n = $in[$k] ?? null;
        $row[$k] = is_int($n) && $n>=0 && $n<100000000 ? $n : null;
    }
    foreach (['photoMatched','looseCartridge','descriptionRead','shippingConflict','inferred','direct','confirmedUnsold'] as $k)
        $row[$k] = ($in[$k] ?? false) === true;
    $row['description'] = sale_text($in['description'] ?? '',12000);
    $row['photos'] = [];
    foreach (array_slice(is_array($in['photos'] ?? null) ? $in['photos'] : [],0,10) as $url)
        if (is_string($url) && preg_match('~^https://i\.ebayimg\.com/images/g/[a-zA-Z0-9_\x7e-]{1,160}/s-l\d{2,4}\.(?:jpe?g|png|webp)$~iD',$url))
            $row['photos'][] = $url;
    // Ranked search groups Good and Very Good as Pre-Owned. Only reuse that
    // refinement when the helper original also passed photo and text checks.
    $reviewedUsed = $row['conditionText']==='Pre-Owned' && $row['source']==='browser-helper'
        && in_array($row['originalGrade'],['Good','Very Good'],true)
        && $row['photoMatched'] && $row['descriptionRead'];
    // Store staff-side decisions, never an arbitrary client-supplied "verified"
    // flag. Only an exact single original with explicit postage can be reused.
    $row['verified'] = $state==='sold' && $row['direct'] && $row['status']==='sold'
        && !$row['inferred'] && !$row['confirmedUnsold'] && !$row['shippingConflict'] && $ship!==null
        && $row['originalTitle']===$row['title'] && $row['originalPrice']===$amount
        && $row['conditionText']!=='' && ($row['conditionText']===$row['originalGrade'] || $reviewedUsed
            || ($row['conditionText']==='New (Other)' && $row['originalGrade']==='Like New'))
        && $row['sellerCountry']!=='' && in_array($row['source'],['browser-helper','compsniper'],true)
        && (!$row['photoMatched'] || count($row['photos'])>0)
        && ($row['units']===null || $row['units']===1);
    return $row;
}

function sale_book(string $root, array $q, ?array $input, int $now, bool $backfill=false): array {
    $key = sale_book_key($q);
    $entry = $input === null ? null : sale_clean($input,$now);
    $dir = $root.'/verified-sales-v1';
    if (!is_dir($dir) && !@mkdir($dir,0700,true) && !is_dir($dir)) throw new RuntimeException();
    $path = $dir.'/'.$key.'.json';
    $lock = @fopen($dir.'/'.substr(sha1($key),0,2).'.lock','c');
    if (!$lock || !flock($lock,$entry ? LOCK_EX : LOCK_SH)) throw new RuntimeException();
    try {
        $rows = is_file($path) ? json_decode((string)file_get_contents($path),true,32,JSON_THROW_ON_ERROR) : [];
        if (!is_array($rows)) throw new RuntimeException();
        if (!$entry) return ['rows'=>array_values($rows)];
        $id = $entry['id'];
        $prior = $rows[$id] ?? null;
        if ($backfill) {
            if ($prior || count($rows)>=120) return ['saved'=>false];
            $entry['history']=true;
        }
        if ($prior && empty($prior['history'])) {
            $same = true;
            foreach (['price','date','title','conditionText','shipping','game','platform'] as $field)
                if ($entry[$field] !== $prior[$field]) $same = false;
            // A failed retry is harmless unless it contradicts the single sale.
            if ($same && $entry['state']==='unknown' && !$entry['shippingConflict'] && !$entry['confirmedUnsold']
                && ($entry['units']===null || $entry['units']===1)
                && !in_array($entry['status'],['ended','active'],true)
                && ($entry['originalPrice']===null || $entry['originalPrice']===$entry['price'])) return ['saved'=>false];
            if ($same && !$entry['description']) $entry['description']=$prior['description'];
            if ($same && !$entry['photos']) $entry['photos']=$prior['photos'];
            if (!$same || !empty($prior['conflict'])) {
                $entry['conflict']=true;
                $entry['verified']=false;
                $entry['previous']=$prior['previous'] ?? array_intersect_key($prior,array_flip(['date','price','shipping','state']));
            }
            unset($rows[$id]);
        }
        $rows = $backfill ? $rows+[$id=>$entry] : [$id=>$entry]+$rows;
        $rows = array_slice($rows,0,120,true);
        $tmp = $path.'.'.bin2hex(random_bytes(6)).'.tmp';
        $json = json_encode($rows,JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES);
        if (file_put_contents($tmp,$json)!==strlen($json) || !rename($tmp,$path)) {
            @unlink($tmp);
            throw new RuntimeException();
        }
        sale_book_catalog($root,'',['product'=>$q['product'],'grade'=>$q['grade'],'game'=>$entry['game'],
            'platform'=>$entry['platform'],'count'=>count($rows),'at'=>$now]);
        return ['saved'=>true,'verified'=>$entry['verified']];
    } finally { fclose($lock); }
}

// Small directory of product/grade keys. Search never opens all the galleries.
function sale_book_catalog(string $root, string $query, ?array $update=null): array {
    $dir=$root.'/verified-sales-v1';
    if (!is_dir($dir)) return [];
    $file=$dir.'/catalog.json';
    $lock=fopen($dir.'/catalog.lock','c');
    if (!$lock || !flock($lock,$update?LOCK_EX:LOCK_SH)) throw new RuntimeException();
    try {
        $index=is_file($file)?json_decode((string)file_get_contents($file),true,32,JSON_THROW_ON_ERROR):[];
        if ($update) {
            $key=sale_book_key($update);
            $index[$key]=$update;
            $tmp=$file.'.tmp';
            $data=json_encode($index,JSON_THROW_ON_ERROR);
            if (file_put_contents($tmp,$data)!==strlen($data) || !rename($tmp,$file)) throw new RuntimeException();
            return [];
        }
        $terms=preg_split('/\s+/',trim(substr($query,0,150)),-1,PREG_SPLIT_NO_EMPTY);
        $results=[];
        foreach ($index as $info) {
            $text=implode(' ',[$info['game'],$info['platform'],$info['grade']]);
            foreach ($terms as $term) if (stripos($text,$term)===false) continue 2;
            $results[]=$info;
        }
        usort($results,static fn($a,$b)=>$b['at']<=>$a['at']);
        return array_slice($results,0,40);
    } finally {fclose($lock);}
}
