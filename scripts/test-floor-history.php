<?php
require __DIR__ . '/../trade-in/floor-history.php';
function check($condition,$msg) { if (!$condition) throw new RuntimeException($msg); }
$directory = sys_get_temp_dir() . '/p2w-history-test-' . bin2hex(random_bytes(8));
if (!mkdir($directory,0700)) throw new RuntimeException('Could not create test folder');
try {
    $input = ['id'=>'test-row-123456','game'=>'Gran Turismo 6','price'=>6000,'staff'=>'A',
        'role'=>'manager','at'=>'spoofed','platform'=>'Playstation 3','photo'=>'private','token'=>'secret',
        'sale'=>['price'=>5988,'title'=>'CIB','item'=>'123456789012','description'=>'secret'],
        'higher'=>array_fill(0,30,['price'=>7500,'item'=>'javascript:bad','why'=>'Edition mismatch'])];
    $row = floor_history_clean($input,'staff');
    check($row['at']!=='spoofed' && $row['role']==='staff','server stamps');
    check(!isset($row['token']) && !isset($row['photo']) && !isset($row['sale']['description']),'no raw fields');
    check(count($row['higher'])===16 && $row['higher'][0]['item']==='','size and link restrictions');
    check(floor_history_clean(['price'=>-1]+$input,'staff')===null,'bad price');
    check(floor_history_clean(['id'=>'../bad']+$input,'staff')===null,'bad id');
    floor_history_store($directory,$row);
    floor_history_store($directory,$row);
    check(count(floor_history_store($directory,null)['rows'])===1,'idempotent retry');
    file_put_contents($directory.'/floor-history-0000000001.jsonl', str_repeat("\n",4194304), FILE_APPEND);
    $row['id']='test-row-654321';
    $row['game']='Pikmin 1 + 2';
    floor_history_store($directory,$row);
    check(count(glob($directory.'/*.jsonl'))===2,'rotate');
    $old = $directory.'/floor-history-0000000001.jsonl';
    file_put_contents($old,rtrim(file_get_contents($old))."\n");
    $found = floor_history_store($directory,null,'TURISMO playstation');
    check(count($found['rows'])===1 && $found['rows'][0]['sale']['price']===5988,'older search');
    check(floor_history_store($directory,null)['rows'][0]['game']==='Pikmin 1 + 2','order');
    check(!floor_history_store($directory,null,'Unrelated')['rows'],'no match');
    echo "PASS private history, trusted role/time, duplicate retry, rotation and manager search\n";
} finally {
    foreach (glob($directory.'/*') as $file) unlink($file);
    rmdir($directory);
}
