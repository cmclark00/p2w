<?php
// Offline boundary tests of the production Amazon helpers; credentials/network are stubbed.
declare(strict_types=1);
const AMZ_MARKETPLACE = 'ATVPDKIKX0DER';
const AMZ_CACHE_SECONDS = 21600;
class TestResponse extends Exception {
    public int $status; public array $payload;
    public function __construct(int $status, array $payload) { parent::__construct(); $this->status = $status; $this->payload = $payload; }
}
function respond(int $status, $data): void { throw new TestResponse($status, $data); }
function respond_raw(int $status, string $json): void { respond($status, json_decode($json, true)); }
function fail(int $status, string $message): void { respond($status, ['error' => $message]); }
function cut_text(string $s, int $n): string { return substr($s, 0, $n); }
function amazon_keys(): array { return ['refreshToken' => 'offline-fixture', 'sandbox' => false]; }
function amazon_error(int $status, string $body): string { return "Amazon HTTP $status"; }
$folder = sys_get_temp_dir() . '/p2w-amazon-test-' . bin2hex(random_bytes(8));
mkdir($folder, 0700);
function data_path(string $name): string { return $GLOBALS['folder'] . '/' . $name; }
$calls = []; $fake = null;
function amazon_get(array $keys, string $path, array $query): array {
    $GLOBALS['calls'][] = [$path, $query];
    return ($GLOBALS['fake'])($path, $query);
}
function amazon_post(array $keys, string $path, array $body): array {
    $GLOBALS['calls'][] = [$path, $body];
    return ($GLOBALS['fakePost'])($path, $body);
}
function check(bool $yes, string $why): void { if (!$yes) throw new RuntimeException($why); }
function response(callable $f): TestResponse { try { $f(); } catch (TestResponse $r) { return $r; } throw new RuntimeException('Expected response'); }
$source = file_get_contents(__DIR__ . '/../trade-in/api.php');
$start = strpos($source, 'function amazon_candidate(');
$end = strpos($source, '// Every save of settings', $start);
eval(str_replace('__DIR__', var_export(dirname(__DIR__) . '/trade-in', true), substr($source, $start, $end - $start)));
try {
    $item = ['asin' => 'B000000001', 'summaries' => [
        ['marketplaceId' => 'OTHER', 'itemName' => 'Wrong marketplace title'],
        ['marketplaceId' => AMZ_MARKETPLACE, 'itemName' => 'Final Fight - Super Nintendo', 'manufacturer'=>'Capcom']],
        'attributes' => ['platform' => [['value' => 'Super Nintendo', 'marketplace_id' => AMZ_MARKETPLACE], ['value' => 'Other platform', 'marketplace_id' => 'OTHER']]]];
    $fake = fn($path, $query) => [200, json_encode(['items' => [$item, array_merge($item, ['asin' => 'B000000002'])], 'pagination' => ['nextToken' => 'more']])];
    check(response(fn()=>amazon_catalog('','','','bad/id'))->status===400,'Reject malformed ASIN');
    check(response(fn()=>amazon_catalog('','title','','B000000001'))->status===400,'Reject mixed search types');
    $catalog = amazon_catalog_items(amazon_keys(), '123456789012');
    check(count($catalog['candidates']) === 2, 'Keep all UPC candidates');
    $direct = response(fn()=>amazon_catalog('','','','B000000001'))->payload;
    check(count($direct['candidates'])===1 && $direct['candidates'][0]['asin']==='B000000001','Exact catalog lookup from PriceCharting');
    check($catalog['candidates'][0]['title'] === 'Final Fight - Super Nintendo', 'Use US summary');
    check($catalog['candidates'][0]['platforms'] === ['Super Nintendo'], 'Keep US structured platform');
    $barcodeItem = $item;
    $barcodeItem['attributes']['externally_assigned_product_identifier'] = [
        ['type'=>'ean','value'=>'5055277023776','marketplace_id'=>AMZ_MARKETPLACE],
        ['type'=>'ean','value'=>'1111111111111','marketplace_id'=>'OTHER'],
        ['type'=>'isbn','value'=>'2222222222222'], ['type'=>'upc','value'=>'invalid']];
    $barcodeItem['identifiers'] = [
        ['marketplaceId'=>AMZ_MARKETPLACE,'identifiers'=>[['identifierType'=>'GTIN','identifier'=>'05055277023776']]],
        ['marketplaceId'=>'OTHER','identifiers'=>[['identifierType'=>'EAN','identifier'=>'3333333333333']]]];
    $barcodeCandidate = amazon_candidate($barcodeItem);
    $regionItem = $item;
    $regionItem['images'] = [
      ['marketplaceId'=>'OTHER','images'=>[['variant'=>'MAIN','link'=>'https://m.media-amazon.com/images/I/import.jpg']]],
      ['marketplaceId'=>AMZ_MARKETPLACE,'images'=>[
        ['variant'=>'MAIN','link'=>'https://m.media-amazon.com/images/I/small.jpg','width'=>100],
        ['variant'=>'MAIN','link'=>'https://m.media-amazon.com/images/I/cover.jpg','width'=>800],
        ['variant'=>'PT01','link'=>'https://m.media-amazon.com/images/I/back.jpg','width'=>500],
        ['variant'=>'PT02','link'=>'https://other.example/image.jpg','width'=>800]]]];
    $regionItem['attributes']['product_description'] = [
        ['value'=>'<p>Japanese Format (NTSC-J)</p>','marketplace_id'=>AMZ_MARKETPLACE],
        ['value'=>'PAL version','marketplace_id'=>'OTHER']];
    $regionItem['attributes']['country_of_origin'] = [['value'=>'Japan']];
    $regionCandidate = amazon_candidate($regionItem);
    $formatted = $regionItem;
    $formatted['attributes']['product_description'][0]['value'] = '<div>Retail release</div><p>Reg<b>ion</b>:&nbsp;Japan</p>';
    $formatted['attributes']['bullet_point'] = [
        ['value'=>'<ul><li>Condition</li><li>Platform: Sega Saturn</li></ul>'],
        ['value'=>'Contents<BR />Manual&#160;only'],
        ['value'=>'<p>   </p>']];
    $details = amazon_candidate($formatted)['regionDetails'];
    check($details === ["Retail release\nRegion: Japan","Condition\nPlatform: Sega Saturn","Contents\nManual only"],
        'Keep Amazon description facts separate for review, without splitting inline formatting');
    check($regionCandidate['photos'] === ['https://m.media-amazon.com/images/I/cover.jpg','https://m.media-amazon.com/images/I/back.jpg'], 'Keep two distinct full-size US catalog images');
    check($regionCandidate['regionDetails'] === ['Japanese Format (NTSC-J)'], 'Preserve US catalog description without other marketplace or manufacturing-country contamination');
    check(amazon_offer_output($regionCandidate, 'New', [])['regionDetails'] === $regionCandidate['regionDetails'], 'Offers retain region evidence for revalidation');
    check($barcodeCandidate['barcodes'] === ['5055277023776','05055277023776'], 'Keep valid marketplace product identifiers only');
    check(amazon_offer_output($barcodeCandidate, 'New', [])['barcodes'] === $barcodeCandidate['barcodes'], 'Offers preserve exact catalog identifiers');
    check($catalog['candidates'][0]['publishers'] === ['Capcom'] && $catalog['candidates'][0]['publisherSource'] === 'amazon-manufacturer', 'Keep game manufacturer, not Nintendo platform brand');
    $publisherItem = $item;
    $publisherItem['attributes']['publisher'] = [['value'=>'Nintendo','marketplace_id'=>AMZ_MARKETPLACE],['value'=>'Ubisoft','marketplace_id'=>'OTHER']];
    check(amazon_candidate($publisherItem)['publishers'] === ['Nintendo'] && amazon_candidate($publisherItem)['publisherSource'] === 'amazon-publisher', 'Explicit US publisher outranks manufacturer');
    $brandOnly = ['asin'=>'B000000003','summaries'=>[['marketplaceId'=>AMZ_MARKETPLACE,'brand'=>'Nintendo','itemName'=>'Mario + Rabbids Nintendo Switch']]];
    check(amazon_candidate($brandOnly)['publishers'] === [], 'Brand and title cannot imply Nintendo publisher');

    check($calls[0][1]['identifiersType'] === 'UPC' && !isset($calls[0][1]['keywords']), 'Identifier query');
    check($catalog['more'] === true, 'Preserve truncated-search indicator');
    check($catalog['nextToken'] === 'more', 'Return pagination token');
    amazon_catalog_items(amazon_keys(), '123456789012'); check(count($calls) === 1, 'Catalog cache');
    amazon_catalog_items(amazon_keys(), '', 'Final Fight Super Nintendo');
    check($calls[1][1]['keywords'] === 'Final Fight Super Nintendo' && !isset($calls[1][1]['identifiers']), 'Keyword fallback query');
    check($calls[1][1]['pageSize'] === 20 && $calls[1][1]['includedData'] === 'summaries,attributes,identifiers,images', 'Bounded catalog evidence including images');
    amazon_catalog_items(amazon_keys(), '', 'Final Fight Super Nintendo', '', 'more');
    check($calls[2][1]['pageToken'] === 'more' && $calls[2][1]['pageSize'] === 20, 'Forward next token without changing page size');
    $pageCalls = count($calls);
    amazon_catalog_items(amazon_keys(), '', 'Final Fight Super Nintendo', '', 'more');
    check(count($calls) === $pageCalls, 'Cache pages separately');
    foreach (['5055277023776'=>'EAN','05055277023776'=>'GTIN'] as $code => $kind) {
        amazon_catalog_items(amazon_keys(), (string)$code);
        check($calls[count($calls)-1][1]['identifiersType'] === $kind, 'Correct identifier type for import barcode');
    }
    foreach ([str_repeat('x', 2049), "bad\ntoken"] as $token) {
        check(response(fn() => amazon_catalog_items(amazon_keys(), '', 'Final Fight Super Nintendo', '', $token))->status === 400, 'Reject malformed page tokens');
    }
    foreach ([['bad', '', ''], ['123456789012', 'search', ''], ['', '', '../secret'], ['', '', ''], ['', str_repeat('x', 241), '']] as $args) {
        check(response(fn() => amazon_catalog_items(amazon_keys(), ...$args))->status === 400, 'Reject malformed lookup parameters');
    }
    $fake = function($path, $query) use ($item) {
        if (str_contains($path, '/catalog/')) return [200, json_encode($item)];
        check(str_contains($path, '/B000000001/offers'), 'Offer identity');
        check($query['ItemCondition'] === 'New', 'Keep new condition');
        return [200, json_encode(['payload' => ['Offers' => [
            ['ListingPrice' => ['Amount' => 40], 'Shipping' => ['Amount' => 5]],
            ['ListingPrice' => ['Amount' => 30], 'Shipping' => ['Amount' => 2], 'SubCondition' => 'new', 'IsFulfilledByAmazon' => true]],
            'Summary' => ['TotalOfferCount' => 8, 'ListPrice' => ['CurrencyCode' => 'USD', 'Amount' => 59.99]]]])];
    };
    $offers = response(fn() => amazon_offers('', 'new', 'B000000001'))->payload;
    check($offers['asin'] === 'B000000001' && $offers['url'] === 'https://www.amazon.com/dp/B000000001', 'ASIN and link stay paired');
    check($offers['title'] === $item['summaries'][1]['itemName'] && $offers['platforms'] === ['Super Nintendo'], 'Offer response uses server-fetched catalog evidence');
    check($offers['lowest'] === 3200 && $offers['offers'][1]['price'] === 4500, 'Sort prices including shipping');
    check($offers['publishers'] === ['Capcom'] && $offers['publisherSource'] === 'amazon-manufacturer', 'Individual offers preserve publisher evidence');
    check($offers['count'] === 8 && $offers['condition'] === 'New', 'Preserve count and condition');
    check($offers['msrp'] === 5999 && $offers['msrpSource'] === 'amazon-list-price', 'MSRP is manufacturer ListPrice, not lowest offer');
    foreach ([[], ['CurrencyCode'=>'EUR','Amount'=>59.99], ['CurrencyCode'=>'USD','Amount'=>0], ['CurrencyCode'=>'USD','Amount'=>'invalid']] as $list) {
        $out = amazon_offer_output(amazon_candidate($item), 'New', ['Summary'=>['ListPrice'=>$list], 'Offers'=>[['ListingPrice'=>['Amount'=>59.99]]]]);
        check($out['msrp'] === null && $out['msrpSource'] === null, 'Never infer MSRP from seller prices or other currencies');
    }
    $before = count($calls); response(fn() => amazon_offers('', 'new', 'B000000001')); check(count($calls) === $before, 'Offer cache');
    check(amazon_cache_file(amazon_keys(), 'offers', ['New']) !== amazon_cache_file(amazon_keys(), 'offers', ['Used']), 'Condition isolation');
    check(amazon_cache_file(amazon_keys(), 'catalog', []) !== amazon_cache_file(['refreshToken' => 'other'], 'catalog', []), 'Credential isolation');
    foreach (['catalog', 'offers'] as $route) check((bool)preg_match("/case 'GET amazon\/$route':\s*require_role\('staff'\)/", $source), 'Staff-only route');
    check((bool)preg_match("/case 'POST amazon\\/offers-batch':\\s*require_role\\('staff'\\)/", $source), 'Batch route is staff-only');
    foreach ([[], array_fill(0, 21, ['asin' => 'B000000001', 'cond' => 'used']), [['asin' => '../secret', 'cond' => 'used']], [['asin' => 'B000000001', 'cond' => 'bad']]] as $bad) {
        check(response(fn() => amazon_offers_batch($bad))->status === 400, 'Reject malformed batches');
    }
    $requests = [];
    for ($i = 10; $i < 16; $i++) $requests[] = ['asin' => 'B' . str_pad((string)$i, 9, '0', STR_PAD_LEFT), 'cond' => 'used'];
    $fake = function ($path, $query) use ($item) {
        if (str_contains($path, '/catalog/')) return [200, json_encode(array_merge($item, ['asin' => basename($path)]))];
        return [200, json_encode(['payload' => ['Offers' => [['ListingPrice' => ['Amount' => 20], 'Shipping' => ['Amount' => 2], 'SubCondition' => 'very_good']]]])];
    };
    $fakePost = function ($path, $body) {
        check($path === '/batches/products/pricing/v0/itemOffers', 'Official batch endpoint');
        check(count($body['requests']) === 6, 'Use batch for six uncached members');
        $responses = [];
        foreach ($body['requests'] as $i => $r) {
            preg_match('#/items/([^/]+)/offers#', $r['uri'], $m); $asin = $m[1];
            $response = ['request' => ['Asin' => $asin, 'ItemCondition' => $r['ItemCondition'], 'MarketplaceId' => AMZ_MARKETPLACE],
                'status' => ['statusCode' => 200], 'body' => ['payload' => ['ASIN' => $asin, 'ItemCondition' => 'Used', 'Summary'=>['ListPrice'=>['CurrencyCode'=>'USD','Amount'=>69.99]],
                    'Offers' => [['ListingPrice' => ['Amount' => 20 + $i], 'Shipping' => ['Amount' => 2], 'SubCondition' => 'very_good']]]]];
            if ($i === 1) { $response['status']['statusCode'] = 429; $response['headers'] = ['Retry-After' => '60']; }
            if ($i === 2) $response['body']['payload']['ASIN'] = 'B999999999';
            if ($i === 3) continue; // Missing member cannot become an empty success.
            if ($i === 4) $responses[] = $response; // Duplicate member is ambiguous.
            $responses[] = $response;
        }
        return [200, json_encode(['responses' => array_reverse($responses)])];
    };
    $batch = response(fn() => amazon_offers_batch($requests))->payload['results'];
    check($batch['B000000010:used']['data']['publishers'] === ['Capcom'], 'Batch preserves publisher evidence');
    check($batch['B000000010:used']['data']['msrp'] === 6999, 'Batch preserves manufacturer MSRP');
    check($batch['B000000010:used']['data']['lowest'] === 2200, 'Batch includes shipping and preserves subcondition');
    check($batch['B000000010:used']['data']['offers'][0]['sub'] === 'very_good', 'Batch grade survives');
    check($batch['B000000015:used']['data']['lowest'] === 2700, 'Reordered response maps by identity, not index');
    foreach ([11, 12, 13, 14] as $i) check(isset($batch['B0000000' . $i . ':used']['error']), 'Failed, mismatched, missing and duplicate members stay incomplete');
    $state = json_decode(file_get_contents(data_path('amazon-throttle.lock')), true);
    check($state['cooldown'] > microtime(true) + 50, 'Member 429 preserves shared cooldown even when envelope is HTTP 200');
    $before = count($calls);
    response(fn() => amazon_offers('', 'used', 'B000000010'));
    response(fn() => amazon_offers_batch([$requests[0], $requests[5]]));
    check(count($calls) === $before, 'Batch and individual endpoints share successful cache entries');
    $retry = response(fn() => amazon_offers_batch([$requests[1]]))->payload['results'];
    check($retry['B000000011:used']['data']['lowest'] === 2200, 'Failed members are retried using singles for a small remaining group');
    $fakePost = fn() => [403, '{}'];
    $fresh = array_map(fn($r) => ['asin' => str_replace('B0000000', 'B0000001', $r['asin']), 'cond' => 'new'], $requests);
    $fallback = response(fn() => amazon_offers_batch($fresh))->payload['results'];
    check(count(array_filter($fallback, fn($r) => isset($r['data']))) === 6, 'Unsupported batch permission retains individual offer checks');
    // A second search for exactly the same ASIN must not erase its original
    // cover. A changed title or platform invalidates the old picture.
    foreach (['B000000091'=>'PS4', 'B000000092'=>'Xbox 360'] as $identity=>$platform) {
        $bare = array_merge($item, ['asin'=>$identity]);
        $bare['attributes']['platform'][0]['value'] = $platform;
        $rich = $bare + ['images'=>[['marketplaceId'=>AMZ_MARKETPLACE,'images'=>[
            ['variant'=>'MAIN','width'=>800,'link'=>'https://m.media-amazon.com/images/I/example.jpg']]]]];
        $fake = fn()=>[200,json_encode(['items'=>[$rich]])];
        amazon_catalog_items(amazon_keys(),'','rich '.$identity);
        $fake = fn()=>[200,json_encode(['items'=>[$bare]])];
        amazon_catalog_items(amazon_keys(),'','no images '.$identity);
        $fake = fn()=>[200,json_encode(['items'=>[['asin'=>$identity]]])];
        amazon_catalog_items(amazon_keys(),'','no title '.$identity);
        $retained = amazon_catalog_items(amazon_keys(),'','',$identity)['candidates'][0];
        check(count($retained['photos'])===1 && $retained['platforms']===[$platform], 'Same identity keeps cover when a sparse page arrives');
        $bare['summaries'][1]['itemName'] .= ' Deluxe Edition';
        $fake = fn()=>[200,json_encode(['items'=>[$bare]])];
        amazon_catalog_items(amazon_keys(),'','changed '.$identity);
        amazon_catalog_items(amazon_keys(),'','rich '.$identity);
        $changed = amazon_catalog_items(amazon_keys(),'','',$identity)['candidates'][0];
        check(!$changed['photos'] && str_contains($changed['title'],'Deluxe Edition'), 'Do not lend a photo to a different edition');
        $standard = $rich;
        unset($standard['images']);
        $fake = fn()=>[200,json_encode(['items'=>[$standard]])];
        amazon_catalog_items(amazon_keys(),'','back to standard '.$identity);
        check(!amazon_catalog_items(amazon_keys(),'','',$identity)['candidates'][0]['photos'], 'Sparse ASIN confirmed');
        $fake = fn()=>throw new Exception('No network access needed to reuse a cached cover');
        amazon_catalog_items(amazon_keys(),'','rich '.$identity);
        check(amazon_catalog_items(amazon_keys(),'','',$identity)['candidates'][0]===$retained, 'Restore cover only when the complete identity matches again');
    }
    foreach (['invalid', '{"errors":[{}]}', '{"items":[{}]}', '{"items":"none"}'] as $broken) {
        $query = 'temporary '.md5($broken);
        $fake = fn()=>[200,$broken];
        check(response(fn()=>amazon_catalog_items(amazon_keys(),'',$query))->status===502, 'Incomplete search is retryable');
        $fake = fn()=>[200,json_encode(['items'=>[$item]])];
        check(count(amazon_catalog_items(amazon_keys(),'',$query)['candidates'])===1, 'Failed search was not cached as empty');
    }
    $fake = fn()=>[200,'{"items":[]}'];
    check(amazon_catalog_items(amazon_keys(),'','genuine empty')['candidates']===[], 'Keep genuine empty pages');
    $validRow = ['ListingPrice'=>['Amount'=>19.99,'CurrencyCode'=>'USD'],'Shipping'=>['Amount'=>0,'CurrencyCode'=>'USD']];
    $payload = ['ASIN'=>'B000000091','ItemCondition'=>'Used','Offers'=>[$validRow]];
    foreach ([
        ['ASIN'=>'B000000092'], ['ItemCondition'=>'New'], ['MarketplaceId'=>'other'],
        ['Identifier'=>['ASIN'=>'B000000092']], ['Identifier'=>['ItemCondition'=>'New']],
        ['Offers'=>[['Shipping'=>['Amount'=>4]]]], ['Offers'=>[['ListingPrice'=>['Amount'=>19.99]]]],
        ['Offers'=>[['Shipping'=>['Amount'=>-3]]+$validRow]], ['Offers'=>[['Shipping'=>['Amount'=>'unknown']]+$validRow]],
        ['Offers'=>[['ListingPrice'=>['Amount'=>30,'CurrencyCode'=>'EUR']]+$validRow]]
    ] as $bad) {
        $fake = fn()=>[200,json_encode(['payload'=>$bad+$payload])];
        check(response(fn()=>amazon_offers('','used','B000000091'))->status===502,'Invalid single response is never cached or used');
    }
    $fake = fn()=>[200,json_encode(['payload'=>$payload])];
    check(response(fn()=>amazon_offers('','used','B000000091'))->payload['lowest']===1999, 'Explicit free shipping remains valid');
    $fake = fn($path,$query)=>[200,json_encode(['payload'=>['Offers'=>[str_contains($path,'B000000091')
        ? ['ListingPrice'=>['Amount'=>30]] : ['Shipping'=>['Amount'=>5]]+$validRow]]])];
    $mixed = response(fn()=>amazon_offers_batch([['asin'=>'B000000091','cond'=>'new'],['asin'=>'B000000092','cond'=>'new']]))->payload['results'];
    check(isset($mixed['B000000091:new']['error']) && $mixed['B000000092:new']['data']['lowest']===2499, 'One bad shipping member does not erase its peer');
    $bare['summaries'][1]['itemName'] .= ' Deluxe Edition';
    $fake = fn()=>[200,json_encode(['items'=>[$bare]])];
    amazon_catalog_items(amazon_keys(),'','new edition for warm check');
    $fake = fn()=>throw new Exception('A warm check must not request a second price');
    $solo=response(fn()=>amazon_offers('','new','B000000092'))->payload;
    $again=response(fn()=>amazon_offers_batch([['asin'=>'B000000092','cond'=>'new']]))->payload['results']['B000000092:new']['data'];
    check($solo===$again && $solo['lowest']===2499 && !str_contains($solo['title'],'Deluxe Edition'), 'Keep the original price attached to its original identity');
    check($solo['catalogEvidence']['asin']==='B000000092' && str_contains($solo['catalogEvidence']['title'],'Deluxe Edition'), 'Expose the separate conflicting identity on cached reads');
    check(!isset($solo['catalogEvidence']['photos']), 'No image transfer from the secondary observation');
    echo "Amazon API offline checks and batch identity, cache, partial failure and fallback checks passed.\n";
} finally {
    foreach (glob($folder . '/cache/*') ?: [] as $file) unlink($file);
    if (is_dir($folder . '/cache')) rmdir($folder . '/cache');
    foreach (glob($folder . '/*') ?: [] as $file) unlink($file);
    rmdir($folder);
}
