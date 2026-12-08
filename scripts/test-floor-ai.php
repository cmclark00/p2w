<?php
declare(strict_types=1);
require __DIR__ . '/../trade-in/floor-ai.php';

$listings = floor_ai_input(['game'=>'Twisted Metal 4', 'platform'=>'Playstation', 'condition'=>'cib', 'listings'=>[
  ['source'=>'Sale', 'title'=>'Twisted Metal 4 with bonus figurine'],
  ['source'=>'Sale', 'title'=>'TM4 PS1 CIB', 'reconsider'=>'Listing does not confirm the selected game or product'],
]])['listings'];
$rows = [
  ['index'=>0, 'reason'=>'Extra bundle items', 'quote'=>'bonus figurine'],
  ['index'=>1, 'reason'=>'Confirmed title match', 'quote'=>'TM4'],
  ['index'=>0, 'reason'=>'Confirmed title match', 'quote'=>'Twisted Metal 4'],
  ['index'=>1, 'reason'=>'Different game', 'quote'=>'TM4'],
  ['index'=>1, 'reason'=>'Confirmed title match', 'quote'=>'wrong listing'],
];
$response = ['status'=>'completed', 'output'=>[['content'=>[['type'=>'output_text',
  'text'=>json_encode(['decisions'=>$rows])]]]]];
$expected = ['excluded'=>[$rows[0]], 'restored'=>[['index'=>1, 'quote'=>'TM4']]];
if (floor_ai_decisions($response, $listings) !== $expected) throw new RuntimeException('Review direction or quote validation failed.');
$response['status'] = 'incomplete';
if (floor_ai_decisions($response, $listings) !== null) throw new RuntimeException('Incomplete response was accepted.');
echo "PASS two-way AI listing decisions\n";

// Exercise the authenticated route's review function with a stand-in provider.
// Capture the actual multimodal request and run the same cache and quota code.
function data_path(string $name): string { return $GLOBALS['fixtureDir'] . '/' . $name; }
function fail(int $status, string $message): void { throw new RuntimeException($message, $status); }
function respond_raw(int $status, string $body): void { throw new RuntimeException($body, $status); }
function http_send($method, $url, $headers, $body): array {
  $GLOBALS['sent'][] = json_decode($body, true);
  return [200,json_encode(['status'=>'completed','output'=>[['content'=>[['type'=>'output_text',
    'text'=>json_encode($GLOBALS['answer'])]]]]])];
}
function review_fixture(array $input, int $expectedStatus = 200): array {
  try { floor_ai_sale($input, 'fixture'); }
  catch (RuntimeException $e) {
    if ($e->getCode() !== $expectedStatus) throw $e;
    return json_decode($e->getMessage(), true) ?: [];
  }
  throw new RuntimeException('No review response');
}
$fixtureDir = sys_get_temp_dir() . '/floor-ai-' . bin2hex(random_bytes(8));
mkdir($fixtureDir);
$sent = [];
$photo = 'https://i.ebayimg.com/images/g/Ab~-Example/s-l1600.webp';
$input = ['game'=>'Twisted Metal 4','platform'=>'Playstation','condition'=>'cib','item'=>'286469968834',
  'title'=>'Twisted Metal 4 PS1 CIB','price'=>6995,'state'=>'unknown','statusText'=>'Sold on October 19.','photos'=>[$photo]];
try {
  $answer = ['statusQuote'=>'Sold on October 19.','photo'=>'consistent','observation'=>'Twisted Metal 4 PS1 disc'];
  $decision = review_fixture($input);
  if (!$decision['saleConfirmed'] || $decision['photo'] !== 'consistent'
      || $sent[0]['input'][0]['content'][1] !== ['type'=>'input_image','image_url'=>$photo,'detail'=>'auto'])
    throw new RuntimeException('Photo or sale evidence did not reach the reviewer');
  // A different game's in-flight review can own this lock stripe. An exact
  // completed hit must still respond immediately, without another model call.
  $lockFiles = glob($fixtureDir . '/floor-ai-*.lock');
  $busyStripe = fopen($lockFiles[0], 'c');
  if (!flock($busyStripe, LOCK_EX | LOCK_NB)) throw new RuntimeException('Finished review still holds its lock');
  try { review_fixture($input); } finally { fclose($busyStripe); }
  if (count($sent) !== 1) throw new RuntimeException('Cache repeated a provider request');
  $input['photos'] = [];
  $answer['statusQuote'] = 'unrelated claim';
  $answer['photo'] = 'mismatch';
  $decision = review_fixture($input);
  if ($decision['saleConfirmed'] || $decision['photo'] !== 'unclear') throw new RuntimeException('Unsupported evidence accepted');
  foreach (['https://other.example/photo.jpg',$photo . '?redirect=x'] as $bad) {
    $input['photos'] = [$bad];
    review_fixture($input,400);
  }
} finally {
  foreach (glob($fixtureDir . '/cache/*') ?: [] as $file) unlink($file);
  if (is_dir($fixtureDir . '/cache')) rmdir($fixtureDir . '/cache');
  foreach (glob($fixtureDir . '/*') ?: [] as $file) unlink($file);
  rmdir($fixtureDir);
}
echo "PASS multimodal sale review, allowed photos, quoted status and cache\n";
