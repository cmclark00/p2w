<?php
declare(strict_types=1);
require __DIR__ . '/../trade-in/floor-ai.php';
$policy = 'Parts or accessories that do not meet our condition standards are replaced with high-quality third-party components such as plastic cases for the games, batteries, and cables.';
if (floor_ai_item_description($policy) !== ''
    || floor_ai_item_description($policy . ' Brand new replacement case.') !== 'Brand new replacement case.'
    || floor_ai_item_description('This game case has been replaced.') !== 'This game case has been replaced.')
  throw new Exception('Keep item-specific conflicts separate from conditional seller policies');
$ps1Title = 'Thunder Force V: Perfect System';
if (!floor_ai_same_cover_title($ps1Title, 'Thunder Force V', $ps1Title, 'Sony PlayStation')
    || floor_ai_same_cover_title($ps1Title, 'Thunder Force V', $ps1Title, 'Saturn')
    || floor_ai_same_cover_title($ps1Title, 'Thunder Force V', $ps1Title . ' Import', 'PS1')
    || floor_ai_cover_platform('Sony PlayStation 1') !== 'playstation 1'
    || floor_ai_cover_platform('Sony PlayStation 1 (PS1)') !== 'playstation 1'
    || floor_ai_cover_platform('PS1 / PS2') === 'playstation 1'
    || floor_ai_cover_platform('Sony PlayStation 2') === 'playstation 1')
  throw new Exception('Check PS1 banner and corroborated subtitle without crossing platforms');
$missing = floor_ai_amazon_decision(['decision'=>'unclear'], ['title'=>'Planet of the Apes'], [],
  ['game'=>'Planet of the Apes','platform'=>'Playstation']);
if ($missing['decision'] !== 'unclear' || !str_contains($missing['evidence'], 'No catalog photos'))
  throw new Exception('Explain missing PS1 evidence without promoting an unclear offer');
if (!floor_ai_same_cover_title('Advance Wars 2: Black Hole Rising', 'Advance Wars 2', 'Advance Wars 2: Black Hole Rising - Nintendo Game Boy Advance', 'Game Boy Advance')
    || floor_ai_same_cover_title('Advance Wars 2: Black Hole Rising', 'Advance Wars 2', 'Advance Wars 2: Black Hole Rising - Nintendo DS', 'Game Boy Advance')
    || !floor_ai_same_cover_title('Super Mario Advance 2: Super Mario World','Super Mario World: Super Mario Advance 2','Super Mario Advance 2 GBA','Game Boy Advance')
    || floor_ai_same_cover_title('Super Mario Advance 3: Super Mario World','Super Mario World: Super Mario Advance 2','Super Mario Advance 2 GBA','Game Boy Advance'))
  throw new RuntimeException('GBA cover, platform and installment agreement');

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
  if ($url === 'https://www.ebay.com/itm/377170786596' && !$follow)
    return [200, '<link rel="canonical" href="' . $url . '"><div class="x-vi-evo-cvip-container--condensed"><div class="x-item-condensed-card__image"><img src="' . $GLOBALS['photo'] . '"></div></div><img src="https://i.ebayimg.com/images/g/Related/s-l500.jpg">'];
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
  $answer = ['statusQuote'=>'Sold on October 19.','photo'=>'consistent','observation'=>'Twisted Metal 4 PS1 disc',
    'editionCheck'=>'matches','editionEvidence'=>'Original PS1 retail disc label'];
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
  $savedAnswer = $answer;
  $cart = array_replace($input, ['item'=>'111111111111','game'=>'Metroid Fusion','title'=>'Metroid Fusion GBA',
    'condition'=>'loose','platform'=>'GameBoy Advance','state'=>'sold','inspectCartridge'=>true,'checkDescription'=>true]);
  $fixtureDescription='This is a single cartridge.';
  $answer['looseCartridge']=true;
  $answer['observation']='One loose US cartridge with readable label.';
  if (!review_fixture($cart)['looseCartridge']
      || !in_array('looseCartridge', end($sent)['text']['format']['schema']['required'], true))
    throw new RuntimeException('Missing original loose-cartridge check');
  $answer['editionCheck']='unclear';
  if (review_fixture(array_replace($cart,['price'=>6100]))['looseCartridge'])
    throw new RuntimeException('Unclear edition accepted as loose stock');
  unset($fixtureDescription);
  $answer=$savedAnswer;
  $setInput = array_replace($input, ['game'=>'Example Game', 'title'=>'Example Game CIB PS1']);
  $answer['observation'] = 'Inner game case matches';
  $answer['editionCheck'] = 'different';
  $answer['editionEvidence'] = 'Outer box reads Premium Set and contains an art book';
  $setReview = review_fixture($setInput);
  if (!$setReview['saleConfirmed'] || $setReview['photo'] !== 'mismatch'
      || $setReview['observation'] !== $answer['editionEvidence']
      || !in_array('editionCheck', end($sent)['text']['format']['schema']['required'], true))
    throw new RuntimeException('Matching inner game overrode the different pictured set');
  $answer['editionCheck'] = 'unclear';
  $answer['editionEvidence'] = 'Outer box label obscured';
  if (review_fixture($setInput + ['titlePhoto'=>true])['photo'] !== 'unclear')
    throw new RuntimeException('Unclear packaging approved a title rescue');
  $answer = $savedAnswer;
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
  $titleInput = array_replace($input, ['titlePhoto'=>true, 'photos'=>[], 'statusText'=>'', 'item'=>'377170786596']);
  $count = count($sent);
  $missing = review_fixture(array_replace($titleInput, ['item'=>'111111111111']));
  if ($missing['photosRead'] || $missing['photo'] !== 'unclear' || count($sent) !== $count)
    throw new RuntimeException('Empty title gallery sent for paid review');
  $gallery = review_fixture($titleInput);
  if (!$gallery['photosRead'] || $gallery['saleConfirmed'] || !str_contains(end($sent)['instructions'], 'printed subtitle')
    || floor_ai_original_gallery('377170786596',true) !== [$photo] || floor_ai_original_gallery('377170786596'))
    throw new RuntimeException('Archived original card was not isolated for title photos');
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
    ['Miami Vice','Miami Vice: The Game','Miami Vice - Sony PSP','PSP','PSP','match'],
    ['Miami Vice','Miami Vice The Game','Miami Vice - Sony PSP (Renewed)','PSP','PlayStation Portable','match'],
    ['The Simpsons','The Simpsons: The Game','The Simpsons - Xbox 360','Xbox 360','Xbox 360','match'],
    ['Transformers: The Game','Transformers','Transformers: The Game - Wii','Wii','Wii','match'],
    ['Transformers: The Game','Transformers','Transformers - Wii','Wii','Wii','unclear'],
    ['Miami Vice','Miami Vice: The Game','Miami Vice - Sony PSP PAL','PSP','PSP','unclear'],
    ['Miami Vice','Miami Vice: The Game','Miami Vice - Sony PSP','PSP','PS Vita','unclear'],
    ['Miami Vice','Miami Vice: The Game','Miami Vice - Sony PS Vita','PSP','PSP','unclear'],
    ['Miami Vice','Miami Vice: The Game','Miami Vice - UMD Movie','PSP','PSP','unclear'],
    ['Miami Vice','Miami Vice: The Game 2','Miami Vice - PSP','PSP','PSP','unclear'],
    ['Miami Vice','Miami Vice: The Game Deluxe','Miami Vice - PSP','PSP','PSP','unclear'],
    ['Miami Vice','Miami Vice: Game','Miami Vice - PSP','PSP','PSP','unclear'],
  ] as [$wanted,$read,$catalog,$system,$banner,$expected]) {
    $row = array_replace($cover, ['coverGame'=>$read,'coverPlatform'=>$banner]);
    $target = ['game'=>$wanted,'platform'=>$system];
    $decision = floor_ai_amazon_decision($row, ['title'=>$catalog], $amazonPhotos, $target);
    if ($decision['decision'] !== $expected) throw new RuntimeException("Game suffix failed for $read / $catalog / $banner");
    $row['releaseContext'] = 'unclear';
    if (floor_ai_amazon_decision($row, ['title'=>$catalog], $amazonPhotos, $target)['decision'] === 'match')
      throw new RuntimeException("Unclear release was accepted for $read");
  }
  // Condition words describe inventory. Still require the whole printed
  // name, the right platform banner and a consistent release.
  foreach ([
    ['Kirby and the Amazing Mirror','Kirby & The Amazing Mirror','Kirby The Amazing Mirror (Gameboy Advance) (Pre-Played - Game Only)','GameBoy Advance','Game Boy Advance','match'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Yoshi Touch Go (Nintendo DS) (Preplayed - Card Only)','Nintendo DS','Nintendo DS','match'],
    ['Ratchet and Clank','Ratchet & Clank','Ratchet and Clank - PS2 (Pre Owned - Disc Only)','Playstation 2','PS2','match'],
    ['Kirby and the Amazing Mirror','Kirby & The Amazing Mirror','Kirby The Amazing Mirror (GBA) (Pre-Played - Game Only)','GameBoy Advance','Game Boy Color','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Yoshi Touch Go 2 (Nintendo DS) (Pre-Played - Game Only)','Nintendo DS','Nintendo DS','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Yoshi Touch Go (Nintendo 3DS) (Pre-Played - Game Only)','Nintendo DS','Nintendo DS','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Yoshi Touch Go (Pre-Played - Game Only) PAL','Nintendo DS','Nintendo DS','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Yoshi Touch Go (Pre-Played - Case Only)','Nintendo DS','Nintendo DS','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Yoshi Touch Go Deluxe (Pre-Played)','Nintendo DS','Nintendo DS','unclear'],
  ] as [$wanted,$read,$catalog,$system,$banner,$expected]) {
    $row = array_replace($cover, ['coverGame'=>$read,'coverPlatform'=>$banner]);
    $target = ['game'=>$wanted,'platform'=>$system];
    $result = floor_ai_amazon_decision($row, ['title'=>$catalog], $amazonPhotos, $target);
    if ($result['decision'] !== $expected) throw new RuntimeException("Used cover check failed for $catalog / $banner");
    $row['releaseContext'] = 'unresolved';
    if (floor_ai_amazon_decision($row, ['title'=>$catalog], $amazonPhotos, $target)['decision'] === 'match')
      throw new RuntimeException("Used label overrode an unresolved release for $catalog");
  }
  // A condition tag may follow the catalog title even when the printed title
  // needs independent corroboration (for example, "&" versus "and").
  foreach ([
    ['Yoshi Touch and Go','Yoshi Touch & Go','Nintendo DS','Nintendo DS',' (Renewed)','match'],
    ['Ratchet and Clank','Ratchet & Clank','Playstation 4','PS4',' - PS4 (Refurbished)','match'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Nintendo DS','Nintendo 3DS',' (Renewed)','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Nintendo DS','Nintendo DS',' 2 (Renewed)','unclear'],
    ['Yoshi Touch and Go','Yoshi Touch & Go','Nintendo DS','Nintendo DS',' (Renewed) PAL','unclear'],
    ['Ratchet and Clank','Ratchet & Clank','Playstation 4','PS4',' Deluxe (Refurbished)','unclear'],
  ] as [$wanted,$read,$system,$banner,$suffix,$expected]) {
    $row = array_replace($cover, ['coverGame'=>$read,'coverPlatform'=>$banner]);
    $fields = ['title'=>$wanted . $suffix];
    $target = ['game'=>$wanted,'platform'=>$system];
    $result = floor_ai_amazon_decision($row, $fields, $amazonPhotos, $target);
    if ($result['decision'] !== $expected) throw new RuntimeException("Condition tag changed cover check for $wanted$suffix / $banner");
    $row['decision'] = 'mismatch';
    $row['evidence'] = 'Australian G rating on cover';
    if (floor_ai_amazon_decision($row, $fields, $amazonPhotos, $target)['decision'] !== 'mismatch')
      throw new RuntimeException('Condition tag overrode a foreign cover');
  }
  foreach ([
    ['Spiderman: Edge of Time','SPIDER-MAN: EDGE OF TIME','Spider-man: The Edge of Time - Nintendo Wii','Nintendo Wii','match'],
    ['Spiderman: Edge of Time','Spider Man: The Edge of Time','Spider-man: The Edge of Time - Nintendo Wii','Wii','match'],
    ['PacMan World 3','Pac-Man World 3','Pac-Man World 3','Wii','match'],
    ['PacMan World 3','Pac-Man World 2','Pac-Man World 3','Wii','unclear'],
    ['Spiderman: Edge of Time','Spider-Man: Edge of Time','Spider-Man: Edge of Time','Wii U','unclear'],
    ['Spiderman: Edge of Time','Spider-Man: Edge of Time Limited Edition','Spider-Man: Edge of Time','Wii','unclear'],
    ['Nowhere','Now Here','Nowhere','Wii','unclear'],
    ['Pokemon Battle Revolution','POKÉMON BATTLE REVOLUTION','Pokemon Battle Revolution','Wii','match'],
    ['Pokemon Battle Revolution','Pokémon Battle Revolution 2','Pokemon Battle Revolution','Wii','unclear'],
    ['Cafe Test',"Cafe\u{0301} Test",'Cafe Test','Wii','match'],
    ['Zelda Skyward Sword','The Legend of Zelda: Skyward Sword','The Legend of Zelda: Skyward Sword - Nintendo Wii','Wii','match'],
    ['Zelda Twilight Princess','The Legend of Zelda Twilight Princess','The Legend of Zelda: Twilight Princess','Wii','match'],
    ['Golden Compass','The Golden Compass','The Golden Compass (Wii)','Nintendo Wii','match'],
    ['Zelda II The Adventure of Link','Zelda II: The Adventure of Link','Zelda II The Adventure of Link','Wii','match'],
    ['Lord of the Rings Two Towers','The Lord of the Rings: The Two Towers','The Lord of the Rings The Two Towers - Wii','Wii','match'],
    ['Zelda Wind Waker','The Legend of Zelda The Wind Waker','The Legend of Zelda: The Wind Waker Wii','Wii','match'],
    ['Zelda Wind Waker','The Legend of Zelda The Wind Waker','The Legend of Zelda: The Wind Waker Wii U','Wii','unclear'],
    ['Zelda Wind Waker','The Legend of Zelda: The Wind Waker','The Legend of Zelda The Wind Waker HD','Wii','unclear'],
    ['Lord of the Rings Two Towers','The Lord of the Rings The Two Towers','The Lord of the Rings The Two Towers','Wii','unclear'],
    ['The Simpsons Hit and Run','The Simpsons Hit & Run','The Simpsons Hit & Run','Wii','match'],
    ['Zelda Skyward Sword','The Legend of Zelda: Skyward Sword','The Legend of Zelda: Skyward Sword - Wii U','Wii','unclear'],
    ['Zelda Skyward Sword','The Legend of Zelda: Skyward Sword','The Legend of Zelda: Skyward Sword PAL','Wii','unclear'],
    ['Zelda Skyward Sword','The Legend of Zelda: Skyward Sword','The Legend of Zelda: Skyward Sword','Wii U','unclear'],
    ['Zelda Skyward Sword','The Legend of Zelda: Skyward Sword HD','The Legend of Zelda: Skyward Sword HD','Wii','unclear'],
    ['Zelda Twilight Princess','The Legend of Zelda Twilight Princess','','Wii','unclear'],
    ['Golden Compass','The Golden Compass','The Golden Compass Bonus Edition','Wii','unclear'],
    ['Golden Compass','The Golden Compass 2','The Golden Compass 2','Wii','unclear'],
    ['Skyward Sword','The Legend of Zelda Skyward Sword','The Legend of Zelda Skyward Sword','Wii','unclear'],
    ['Compass','The Compass','The Compass','Wii','unclear'],
    ['God of War 2','God of War II','God of War II - Wii','Wii','match'],
    ['Final Fantasy IX','Final Fantasy 9','Final Fantasy IX','Wii','match'],
    ['Black Ops II','Black Ops 2','Black Ops 2','Wii','match'],
    ['Kingdom Hearts III','Kingdom Hearts 3','Kingdom Hearts 3 - Wii U','Wii','unclear'],
    ['Final Fantasy IX','Final Fantasy 9','Final Fantasy VIII','Wii','unclear'],
    ['Final Fantasy IX','Final Fantasy 9','','Wii','unclear'],
    ['Final Fantasy IX','Final Fantasy 9','Final Fantasy 9 Deluxe','Wii','unclear'],
    ['Final Fantasy IX','Final Fantasy 8','Final Fantasy 8','Wii','unclear'],
    ['Final Fantasy IX','Final Fantasy 9 HD','Final Fantasy 9 HD','Wii','unclear'],
    ['Mega Man X','Mega Man 10','Mega Man 10','Wii','unclear'],
    ['Example V','Example 5','Example 5','Wii','unclear'],
    ['Example Story 02','Example Story II','Example Story II','Wii','unclear'],
    ["Kirby's Epic Yarn","Kirbys Epic Yarn","Kirbys Epic Yarn - Nintendo Wii","Wii","match"],
    ["Luigis Mansion","Luigi’s Mansion","Luigi's Mansion","Wii","match"],
    ["Assassin's Creed","Assassins Creed","Assassin's Creed","Wii","match"],
    ["Baldur's Gate","Baldur S Gate","Baldur's Gate","Wii","unclear"],
    ["Dragon's Dogma","Dragon Dogma","Dragon's Dogma","Wii","unclear"],
    ["Dragon's Dogma","Dragons Dogma","Dragons Dogma 2","Wii","unclear"],
    ["Dragon's Dogma","Dragons Dogma","Dragons Dogma Wii U","Wii","unclear"],
    ["Dragon's Dogma","Dragons Dogma","","Wii","unclear"],
    ["Dragon's Dogma","Dragons Dogma Deluxe","Dragons Dogma Deluxe","Wii","unclear"],
    ['NCAA Football 2006','NCAA Football 06','NCAA Football 06 - Wii','Wii','match'],
    ['NHL 07','NHL 2007','NHL 07','Wii','match'],
    ['MVP Baseball 2005','MVP Baseball 05','MVP Baseball 05','Wii','match'],
    ['MVP Baseball 2005','MVP Baseball 04','MVP Baseball 04','Wii','mismatch'],
    ['FIFA 99','FIFA 1999','FIFA 1999','Wii','match'],
    ['Madden 2005','Madden NFL 05','Madden NFL 05','Wii','match'],
    ['Tiger Woods 2005','Tiger Woods PGA Tour 2005','Tiger Woods PGA Tour 2005','Wii','match'],
    ['NCAA Football 2006','NCAA Football 05','NCAA Football 05','Wii','mismatch'],
    ['NCAA Football 2006','NCAA Football 06','NCAA Football 06 - Wii U','Wii','mismatch'],
    ['NCAA Football 2006','NCAA Football 06','NCAA Football 06 PAL','Wii','mismatch'],
    ['NCAA Football 2006','NCAA Football 06','NCAA Football 06 Deluxe','Wii','mismatch'],
    ['NCAA Football 2006','NCAA Football 06','','Wii','mismatch'],
    ['NCAA Football 2006','NCAA Football 06','NCAA Football 06','Wii U','unclear'],
    ['FIFA 99','FIFA 2099','FIFA 2099','Wii','mismatch'],
    ['Final Fantasy 13','Final Fantasy 2013','Final Fantasy 2013','Wii','mismatch'],
    ['NBA 2K13','NBA 2013','NBA 2013','Wii','unclear'],
  ] as [$wanted, $read, $catalog, $banner, $expected]) {
    $row = array_replace($cover, ['coverGame'=>$read, 'coverPlatform'=>$banner]);
    $decision = floor_ai_amazon_decision($row, ['title'=>$catalog], $amazonPhotos, ['game'=>$wanted,'platform'=>'Wii']);
    if ($decision['decision'] !== $expected) throw new RuntimeException("Cover title comparison failed for $wanted / $read / $banner");
  }
  foreach ([
    ['NES','Nintendo Entertainment System','Kirby Air Riders','match','image'],
    ['Super Nintendo','Super Nintendo Entertainment System','Kirby Air Riders','match','image'],
    ['NES','Super Nintendo Entertainment System','Kirby Air Riders','unclear','none'],
    ['Nintendo 64','N64','Kirby Air Riders','match','image'],
    ['GameBoy','Game Boy','Kirby Air Riders','match','image'],
    ['GameBoy Advance','Game Boy Advance','Kirby Air Riders','match','image'],
    ['GameBoy Advance','GBC','Kirby Air Riders','unclear','none'],
    ['GameBoy Color','Game Boy Color','Kirby Air Riders','match','image'],
    ['GameBoy Color','Game Boy','Kirby Air Riders','unclear','none'],
    ['GameBoy','Game Boy Advance','Kirby Air Riders','unclear','none'],
    ['Sega Genesis','Genesis','Kirby Air Riders','match','image'],
    ['Sega Genesis','Mega Drive','Kirby Air Riders','unclear','none'],
    ['Sega Saturn','Saturn','Kirby Air Riders','match','image'],
    ['Sega Dreamcast','Dreamcast','Kirby Air Riders','match','image'],
    ['Sega Dreamcast','Dreamcast PAL','Kirby Air Riders','unclear','none'],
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
