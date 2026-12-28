<?php
// Offline. No key, no paid requests and no production state.
declare(strict_types=1);
require __DIR__.'/../trade-in/compsniper.php';
function fail(int $code, string $msg): void { throw new RuntimeException($msg, $code); }
function data_path(string $name): string { return sys_get_temp_dir().'/p2w-test-'.getmypid().'-'.$name; }
function read_json(string $name) { global $store; return $store[$name] ?? null; }
function write_atomic(string $name, string $json): void { throw new Exception('Unexpected write'); }
function expect_error(int $code, callable $fn): void {
  try { $fn(); } catch (RuntimeException $e) {
    if ($e->getCode() === $code) return;
    throw $e;
  }
  throw new Exception('Expected error '.$code);
}
$q = ['keyword'=>'Tekken 4 PS2&limit=10', 'sort'=>'quantityAscending'];
$request = comp_request($q);
parse_str(explode('?', $request)[1], $args);
if ($args['limit'] !== '50' || $args['keyword'] !== $q['keyword']
    || (new DateTime($args['startDate']))->diff(new DateTime($args['endDate']))->days !== 90)
  throw new Exception('Incorrect query');
parse_str(explode('?',comp_request($q+['backup'=>true,'page'=>3]))[1],$history);
if ($history['page'] !== '3' || $history['singleUnitOnly'] !== 'true'
    || $history['startDate'] !== (new DateTimeImmutable($args['endDate']))->modify('-3 years')->format('Y-m-d'))
  throw new Exception('Incorrect history window');
expect_error(400,fn()=>comp_request($q+['page'=>4]));
$ranked=comp_request(['keyword'=>'Kingdom Hearts PS2','sort'=>'ranked']);
if (!str_contains($ranked,'count=240') || !str_contains($ranked,'bestOfferPrice=true') || !str_contains($ranked,'sold=true') || !str_contains($ranked,'pricePlusPostageHighest')) throw new Exception('Missing sold filter');
expect_error(400, fn()=>comp_request(['itemId'=>'356524439975&x=1']));
expect_error(400, fn()=>comp_request(['keyword'=>'x','sort'=>'invalid']));
expect_error(409, fn()=>comp_lookup($q,''));
$store['compsniper-budget.json'] = ['day'=>gmdate('Y-m-d'),'count'=>250];
$store[comp_cache_name($request)] = ['expires'=>time()+60,'data'=>['results'=>[]]];
try {
  if (!comp_lookup($q,'test')['cached']) throw new Exception('Expected cached page');
  expect_error(429,fn()=>comp_lookup($q+['fresh'=>true],'test'));
  expect_error(429, fn()=>comp_lookup(['itemId'=>'356524439975'],'test'));
  $store[comp_cache_name($request)]['expires'] = time()-1;
  expect_error(429, fn()=>comp_lookup($q,'test'));
} finally {
  foreach ([$request,comp_request(['itemId'=>'356524439975'])] as $r)
    @unlink(data_path('comp-'.substr(hash('sha256',$r),0,2).'.lock'));
  @unlink(data_path('compsniper.lock'));
}
echo "PASS CompSniper query, key, expiry, cache and daily budget checks\n";
