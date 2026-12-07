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
