<?php
// Private floor decision receipts. Never accept a client timestamp, role,
// arbitrary URLs, seller text, photos, prompts, credentials or raw responses.
function floor_history_clean(array $in, string $role): ?array {
    $text = static function ($v, int $n = 160): string {
        if (!is_string($v)) return '';
        $s = trim(preg_replace('/[\x00-\x1f\x7f]+/', ' ', $v));
        return preg_match('/^.{0,' . $n . '}/us', $s, $m) ? $m[0] : '';
    };
    $money = static function ($v) {
        return is_int($v) && $v >= 0 && $v <= 100000000 ? $v : null;
    };
    $id = $text($in['id'] ?? null, 65);
    $game = $text($in['game'] ?? null, 200);
    $price = $money($in['price'] ?? null);
    if (!preg_match('/^[a-zA-Z0-9-]{12,64}$/D', $id) || $game === '' || $price === null) return null;
    $out = ['id'=>$id, 'game'=>$game, 'price'=>$price, 'role'=>$role, 'at'=>gmdate('c')];
    foreach (['platform','condition','staff','session','version','helper','ai','research','source','stock','amazonStatus','pcId'] as $key)
        $out[$key] = $text($in[$key] ?? null);
    $out['math'] = $text($in['math'] ?? null, 640);
    foreach (['basis','pc','gs','amazon','used','new','renewed','msrp'] as $key)
        $out[$key] = $money($in[$key] ?? null);
    foreach (['review','timeout','quick'] as $key) $out[$key] = ($in[$key] ?? null) === true;
    $sale = static function ($s) use ($text,$money) {
        if (!is_array($s) || !$money($s['price'] ?? null)) return null;
        $item = $text($s['item'] ?? null, 16);
        return ['item'=>preg_match('/^\d{9,15}$/D', $item) ? $item : '', 'title'=>$text($s['title'] ?? null, 200),
            'date'=>$text($s['date'] ?? null, 20), 'price'=>$s['price'], 'shipping'=>$money($s['shipping'] ?? null),
            'why'=>$text($s['why'] ?? null, 220)];
    };
    $out['sale'] = $sale($in['sale'] ?? null);
    $out['higher'] = [];
    $out['higherCount'] = min(10000, $money($in['higherCount'] ?? null) ?? 0);
    foreach (array_slice(is_array($in['higher'] ?? null) ? $in['higher'] : [], 0, 16) as $row) {
        $saved = $sale($row);
        if ($saved) $out['higher'][] = $saved;
    }
    return $out;
}

// Append under a separate lock shared by all registers. Keep at most 16
// four-MiB segments. Only manager lookups scan older segments.
function floor_history_store(string $directory, ?array $row, string $query = ''): array {
    $lock = @fopen($directory . '/floor-history.lock', 'c');
    if (!$lock || !flock($lock, $row ? LOCK_EX : LOCK_SH)) throw new RuntimeException('History lock failed');
    try {
        $files = glob($directory . '/floor-history-*.jsonl');
        if ($files === false) throw new RuntimeException('History unavailable');
        rsort($files, SORT_STRING);
        if ($row) {
            $line = json_encode($row, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            if (!$line || strlen($line) > 49152) throw new RuntimeException('Invalid history record');
            $file = $files[0] ?? null;
            if ($file) {
                clearstatcache(true, $file);
                // Retries carry the same receipt ID. Check recent concurrent writes.
                $tail = file_get_contents($file, false, null, max(0, filesize($file) - 524288));
                if ($tail === false) throw new RuntimeException('History unavailable');
                if (strpos($tail, '{"id":"' . $row['id'] . '"') !== false) return ['saved'=>true];
            }
            if (!$file || filesize($file) + strlen($line) + 1 > 4194304) {
                $seq = $file ? (int)substr(basename($file), 14, 10) + 1 : 1;
                $file = sprintf('%s/floor-history-%010d.jsonl', $directory, $seq);
                array_unshift($files, $file);
            }
            if (file_put_contents($file, $line . "\n", FILE_APPEND) !== strlen($line)+1)
                throw new RuntimeException('History write failed');
            @chmod($file, 0600);
            foreach (array_slice($files,16) as $old) @unlink($old);
            return ['saved'=>true];
        }
        $found = [];
        $words = preg_split('/\s+/', trim(substr($query,0,160)), -1, PREG_SPLIT_NO_EMPTY);
        foreach ($files as $file) {
            $lines = file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
            if ($lines === false) throw new RuntimeException('History unavailable');
            for ($i=count($lines)-1; $i>=0; $i--) {
                $r = json_decode($lines[$i], true);
                if (!isset($r['id'], $r['game'])) continue;
                $haystack = implode(' ', [$r['game'],$r['platform'],$r['condition'],$r['staff'],$r['session'],$r['pcId']]);
                foreach ($words as $word) if (stripos($haystack,$word) === false) continue 2;
                $found[] = $r;
                if (count($found) >= 40) break 2;
            }
        }
        return ['rows'=>$found];
    } finally {
        flock($lock, LOCK_UN);
        fclose($lock);
    }
}
