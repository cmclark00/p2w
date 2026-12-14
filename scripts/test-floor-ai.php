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
// Capture the actual multimodal request and run the same cache and usage counter.
function data_path(string $name): string { return $GLOBALS['fixtureDir'] . '/' . $name; }
function fail(int $status, string $message): void { throw new RuntimeException($message, $status); }
function respond_raw(int $status, string $body): void { throw new RuntimeException($body, $status); }
function http_send($method, $url, $headers, $body): array {
  $GLOBALS['sent'][] = json_decode($body, true);
  if (isset($GLOBALS['providerError'])) return [429,json_encode(['error'=>['code'=>$GLOBALS['providerError'],'message'=>'private detail']])];
  return [200,json_encode(['status'=>'completed','output'=>[['content'=>[['type'=>'output_text',
    'text'=>json_encode($GLOBALS['answer'])]]]]])];
}
function amazon_keys(): array { return ['fixture'=>true]; }
function amazon_catalog_items($keys, $upc, $query, $asin): array {
  return ['candidates'=>[['asin'=>$asin, 'title'=>'Madden NFL 27', 'platforms'=>['PlayStation 5'],
    'regionDetails'=>['Includes the physical game.'], 'photos'=>$GLOBALS['amazonPhotos']]]];
}
function cut_text(string $s, int $n): string { return substr($s, 0, $n); }
function http_get(string $url, bool $follow, int $timeout): array {
  if ($url === 'https://www.ebay.com/itm/318756451646' && !$follow)
    return [200, '<link rel="canonical" href="' . $url . '"><div id="PicturePanel"><div class="ux-image-carousel-item"><img data-zoom-src="' . $GLOBALS['photo'] . '"></div></div><main id="mainContent"></main>'];
  if ($url === 'https://www.ebay.com/itm/111111111111' && !$follow) return [404,''];
  if ($url === 'https://itm.ebaydesc.com/itmdesc/111111111111' && !$follow)
    return [200, '<div id="ds_div">' . ($GLOBALS['fixtureDescription'] ?? 'Includes original PS3 Gran Turismo 6 Anniversary Edition disc and case.') . '</div>'];

  if ($url === $GLOBALS['photo'] && !$follow && $timeout <= 2) return [200, $GLOBALS['imageBytes'] ?? '<html>Unavailable</html>'];
  if ($url === 'https://www.ebay.com/itm/286469968834' && !$follow && $timeout <= 4)
    return [200, '<link rel="canonical" href="' . $url . '"><main id="mainContent"><div class="ux-image-carousel-item"><img src="' . $GLOBALS['photo'] . '"></div></main>'];
  if ($url !== 'https://itm.ebaydesc.com/itmdesc/286469968834' || $follow || $timeout > 3) throw new RuntimeException('Wrong description request');
  return [200, '<p>Other items</p><div data-testid="x-item-description-child"><style>.unrelated{}</style><p>Two controllers included.</p><p>Warranty included.</p></div>'];
}
function review_fixture(array $input, int $expectedStatus = 200, string $review = 'floor_ai_sale'): array {
  try { $review($input, 'fixture'); }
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
  $usageFile = data_path('floor-ai-usage.json');
  file_put_contents($usageFile, json_encode(['date'=>gmdate('Y-m-d'), 'calls'=>500]));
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
  if (count($sent) !== 1 || floor_ai_usage()['calls'] !== 501) throw new RuntimeException('Request 501 blocked or cache hit counted');
  $answer['descriptionConflict'] = 'Two controllers included.';
  $decision = review_fixture($input + ['checkDescription'=>true]);
  if (!$decision['descriptionRead'] || $decision['descriptionConflict'] !== $answer['descriptionConflict']
      || json_decode(end($sent)['input'][0]['content'][2]['text'],true)['sellerDescription'] !== 'Two controllers included. Warranty included.')
    throw new RuntimeException('Did not review the item-specific seller text');
  $answer['descriptionConflict'] = 'Three controllers included.';
  $decision = review_fixture(array_replace($input, ['title'=>'Alternate title', 'checkDescription'=>true]));
  if ($decision['descriptionConflict'] !== '') throw new RuntimeException('Accepted an invented seller quote');
  $input['photos'] = [];
  $answer['statusQuote'] = 'unrelated claim';
  $answer['photo'] = 'mismatch';
  $decision = review_fixture($input);
  if ($decision['saleConfirmed'] || $decision['photo'] !== 'unclear') throw new RuntimeException('Unsupported evidence accepted');
  $decision = review_fixture($input + ['retryPhoto'=>true]);
  if (!$decision['photosRead'] || $decision['photo'] !== 'mismatch'
      || end($sent)['input'][0]['content'][1] !== ['type'=>'input_image','image_url'=>$photo,'detail'=>'high'])
    throw new RuntimeException('Retry did not recover the original photo for a fresh detailed review');
  if (floor_ai_original_gallery('318756451646') !== [$photo]) throw new RuntimeException('Separate picture panel missed');
  $textInput = array_replace($input, ['game'=>'Gran Turismo 6 Anniversary Edition','platform'=>'Playstation 3',
    'title'=>'Gran Turismo 6 Anniversary Edition PS3 Racing Game','price'=>5988,'item'=>'111111111111',
    'state'=>'sold','checkDescription'=>true,'retryPhoto'=>true]);
  $savedAnswer=$answer;
  $answer=['photo'=>'unclear','observation'=>'','descriptionConflict'=>'','statusQuote'=>$textInput['statusText'],
    'exactTitle'=>true,'sellerEvidence'=>'Includes original PS3 Gran Turismo 6 Anniversary Edition disc and case.'];
  $textResult=review_fixture($textInput);
  if (!$textResult['sellerSupported'] || !$textResult['exactTitle'] || $textResult['photosRead'] || !$textResult['saleConfirmed']
    || !isset(end($sent)['text']['format']['schema']['properties']['exactTitle'])) throw new RuntimeException('Seller evidence missed');
  $answer['sellerEvidence']='Imaginary seller quote';
  if (review_fixture($textInput)['sellerSupported']) throw new RuntimeException('Invented quote accepted');
  $answer['sellerEvidence']='Gran Turismo 6 Anniversary Edition';
  if (review_fixture($textInput)['sellerSupported']) throw new RuntimeException('Title echo accepted');
  foreach ([
    ['Gran Turismo 6 Anniversary Edition PS3 Racing Game','PS3 Gran Turismo 6 Anniversary Edition Racing Game'],
    ['God of War II PS2 CIB','God of War II - PS2 CIB.'],
    ['Final Fantasy IX PS1 CIB','PS1 Final Fantasy IX CIB'],
    ['Sonic Advance 3 GBA','Sonic Advance 3 (GBA)'],
  ] as [$listing, $fixtureDescription]) {
    $answer['sellerEvidence']=$fixtureDescription;
    if (review_fixture(array_replace($textInput, ['title'=>$listing]))['sellerSupported'])
      throw new RuntimeException('Reordered or reformatted listing title counted as seller evidence');
  }
  unset($fixtureDescription);
  $answer=$savedAnswer;
  echo "PASS separate picture panel and verified seller text fallback\n";
  $imageBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZUAAAAASUVORK5CYII=');
  $retry = array_merge($input, ['photos'=>[$photo], 'retryPhoto'=>true]);
  $answer['photo'] = 'unclear';
  review_fixture($retry);
  if (end($sent)['input'][0]['content'][1]['image_url'] !== 'data:image/png;base64,' . base64_encode($imageBytes))
    throw new RuntimeException('Retry did not provide the image bytes');
  $answer['photo'] = 'consistent';
  if (review_fixture($retry)['photo'] !== 'consistent') throw new RuntimeException('Inconclusive review persisted across scans');
  foreach (['https://other.example/photo.jpg',$photo . '?redirect=x'] as $bad) {
    $input['photos'] = [$bad];
    review_fixture($input,400);
  }
  $amazonPhotos = ['https://m.media-amazon.com/images/I/cover.jpg'];
  $catalogInput = ['game'=>'Madden NFL 27','platform'=>'PlayStation 5','asin'=>'B000000027'];
  $answer = ['decision'=>'mismatch','source'=>'image','evidence'=>'Cover reads Madden NFL 26'];
  $decision = review_fixture($catalogInput, 200, 'floor_ai_amazon');
  $content = end($sent)['input'][0]['content'];
  if ($decision !== $answer || $content[1]['image_url'] !== $amazonPhotos[0]
      || $content[1]['detail'] !== 'high'
      || !str_contains($content[0]['text'], 'Includes the physical game.')) throw new RuntimeException('Missing Amazon cover or description');
  $amazonPhotos = [];
  if (review_fixture($catalogInput, 200, 'floor_ai_amazon')['decision'] !== 'unclear') throw new RuntimeException('Accepted unseen Amazon cover');
  $catalogInput['asin'] = 'B000000028';
  $answer = ['decision'=>'mismatch','source'=>'description','evidence'=>'Digital code only'];
  if (review_fixture($catalogInput, 200, 'floor_ai_amazon')['decision'] !== 'unclear') throw new RuntimeException('Accepted invented Amazon description');
  $amazonPhotos = ['https://m.media-amazon.com/images/I/cover.jpg'];
  $cover = ['decision'=>'match','source'=>'image','evidence'=>'The title and platform agree.',
    'coverGame'=>'MADDEN NFL 27','coverPlatform'=>'PS5','releaseContext'=>'consistent'];
  foreach ([
    [$cover, 'match'],
    [array_merge($cover, ['coverGame'=>'MADDEN NFL 26']), 'mismatch'],
    [array_merge($cover, ['coverPlatform'=>'PS4']), 'mismatch'],
    [array_merge($cover, ['releaseContext'=>'unresolved','decision'=>'unclear']), 'unclear'],
    [array_merge($cover, ['coverGame'=>'']), 'unclear'],
    [array_merge($cover, ['coverPlatform'=>'Xbox One','source'=>'title','evidence'=>'Madden NFL 27']), 'unclear'],
  ] as $i => [$answer, $expected]) {
    $catalogInput['asin'] = sprintf('B%09d', 100 + $i);
    $actual = review_fixture($catalogInput, 200, 'floor_ai_amazon');
    if ($actual['decision'] !== $expected || ($expected === 'match' && (!str_contains($actual['evidence'],'MADDEN NFL 27')
        || !str_contains($actual['evidence'],'PS5') || $actual['source'] !== 'image'))) throw new RuntimeException('Cover verification regression ' . $i);
  }
  foreach ([
    ['Spiderman: Edge of Time','SPIDER-MAN: EDGE OF TIME','Spider-man: The Edge of Time - Nintendo Wii','Nintendo Wii','match'],
    ['Spiderman: Edge of Time','Spider Man: The Edge of Time','Spider-man: The Edge of Time - Nintendo Wii','Wii','match'],
    ['PacMan World 3','Pac-Man World 3','Pac-Man World 3','Wii','match'],
    ['PacMan World 3','Pac-Man World 2','Pac-Man World 3','Wii','unclear'],
    ['Spiderman: Edge of Time','Spider-Man: Edge of Time','Spider-Man: Edge of Time','Wii U','unclear'],
    ['Spiderman: Edge of Time','Spider-Man: Edge of Time Limited Edition','Spider-Man: Edge of Time','Wii','unclear'],
    ['Nowhere','Now Here','Nowhere','Wii','unclear'],
  ] as [$wanted, $read, $catalog, $banner, $expected]) {
    $row = array_replace($cover, ['coverGame'=>$read, 'coverPlatform'=>$banner]);
    $decision = floor_ai_amazon_decision($row, ['title'=>$catalog], $amazonPhotos, ['game'=>$wanted,'platform'=>'Wii']);
    if ($decision['decision'] !== $expected) throw new RuntimeException("Cover title comparison failed for $wanted / $read / $banner");
  }
  foreach ([
    ['Wii U','Nintendo WiiU','Kirby Air Riders','match','image'],
    ['Wii','WiiU','Kirby Air Riders','unclear','none'],
    ['Xbox One','XboxOne','Kirby Air Riders','match','image'],
    ['Xbox 360','X360','Kirby Air Riders','match','image'],
    ['Xbox','XB360','Kirby Air Riders','unclear','none'],
    ['Xbox 360','XB1','Kirby Air Riders','unclear','none'],
    ['Nintendo Switch 2','Switch2','Kirby Air Riders','match','image'],
    ['Nintendo Switch 2','Nintendo Switch','','unclear','none'],
    ['Nintendo Switch','Switch 2','','unclear','none'],
    ['Nintendo 3DS','3DS','Kirby Air Riders','match','image'],
    ['Nintendo 3DS','DS','','unclear','none'],
    ['Playstation 5','PS4','','mismatch','image'],
    ['Playstation 5','','Kirby Air Riders 2','unclear','none'],
    ['Nintendo Switch 2','Switch2','','match','title'],
    ['Nintendo Switch 2','','Kirby Air Riders','match','title']
  ] as [$wanted, $banner, $title, $expected, $source]) {
    $row = array_replace($cover, ['coverGame'=>$title,'coverPlatform'=>$banner,'source'=>'title','evidence'=>'Kirby Air Riders']);
    $decision = floor_ai_amazon_decision($row, ['title'=>'Kirby Air Riders'], $amazonPhotos, ['game'=>'Kirby Air Riders','platform'=>$wanted]);
    if ($decision['decision'] !== $expected || $decision['source'] !== $source)
      throw new RuntimeException("Partial Amazon cover check failed for $wanted / $banner / $title");
  }
  $row = array_replace($cover, ['coverGame'=>'Madden NFL 26','coverPlatform'=>'','source'=>'title','evidence'=>'Madden NFL 27']);
  if (floor_ai_amazon_decision($row, ['title'=>'Madden NFL 27'], $amazonPhotos, $catalogInput)['decision'] !== 'mismatch')
    throw new RuntimeException('Wrong numbered game cannot pass on text when the platform is unreadable');
  $ps1 = ['game'=>'WWF Wrestlemania The Arcade Game','platform'=>'Playstation','asin'=>'B000000901'];
  $answer = array_merge($cover, ['ps1Case'=>'long_box','coverGame'=>$ps1['game'],'coverPlatform'=>'PlayStation']);
  $boxed = review_fixture($ps1, 200, 'floor_ai_amazon');
  if ($boxed['ps1Case'] !== 'long_box' || !in_array('ps1Case', end($sent)['text']['format']['schema']['required'], true))
    throw new RuntimeException('PS1 photographed case format missing');
  $ps1['game'] .= ' [Long Box]';
  $answer['coverPlatform'] = 'PS1';
  $matchingBox = review_fixture($ps1, 200, 'floor_ai_amazon');
  if ($matchingBox['decision'] !== 'match' || $matchingBox['coverPlatform'] !== 'PS1')
    throw new RuntimeException('Could not confirm the named long-box release from the cover');
  $amazonPhotos = [];
  $ps1['asin'] = 'B000000902';
  if (review_fixture($ps1, 200, 'floor_ai_amazon')['ps1Case'] !== 'unclear')
    throw new RuntimeException('Accepted PS1 packaging evidence without a photo');
  $search = ['game'=>'Scarface: The World Is Yours','platform'=>'Playstation 2','words'=>['Scarface','The','World','Is','Yours']];
  $answer = ['keep'=>[0]];
  $before = count($sent);
  if (review_fixture($search,200,'floor_ai_search') !== $answer || review_fixture($search,200,'floor_ai_search') !== $answer
      || count($sent) !== $before + 1 || json_decode(end($sent)['input'],true) !== $search)
    throw new RuntimeException('Sparse discovery lost the game identity or repeated its model call');
  review_fixture(array_replace($search,['words'=>['Scarface']]),400,'floor_ai_search');
  echo "PASS sparse Scarface search suggestion and cache\n";
  if (floor_ai_usage()['calls'] !== 500 + count($sent)) throw new RuntimeException('Wrong request count');
  file_put_contents($usageFile, json_encode(['date'=>'2000-01-01','calls'=>9876]));
  if (floor_ai_usage()['calls'] !== 0) throw new RuntimeException('Count must roll over at midnight UTC');
  foreach (['credit_balance_exhausted'=>'API credits exhausted.', 'project_spend_limit_exceeded'=>'API billing or usage limit reached.',
      'rate_limit_exceeded'=>'AI pricing unavailable (provider HTTP 429).'] as $providerError=>$message) {
    try { floor_ai_request([], 'fixture'); throw new RuntimeException('Missing error'); }
    catch (RuntimeException $e) {
      if ($e->getMessage() !== $message || $e->getCode() !== ($providerError === 'rate_limit_exceeded' ? 503 : 429)) throw $e;
    }
  }
  unset($providerError);
  if (floor_ai_usage()['calls'] !== 3) throw new RuntimeException('Failed requests went uncounted');
  unlink($usageFile);
  mkdir($usageFile);
  try {
    $before = count($sent);
    floor_ai_request([], 'fixture');
    if (count($sent) !== $before + 1) throw new RuntimeException('Usage counter blocked pricing');
  } finally { rmdir($usageFile); }
  echo "PASS no local daily cap, cached hits, UTC rollover and distinct provider errors\n";
} finally {
  foreach (glob($fixtureDir . '/cache/*') ?: [] as $file) unlink($file);
  if (is_dir($fixtureDir . '/cache')) rmdir($fixtureDir . '/cache');
  foreach (glob($fixtureDir . '/*') ?: [] as $file) unlink($file);
  rmdir($fixtureDir);
}
echo "PASS multimodal sale review, allowed photos, quoted status and cache\n";
