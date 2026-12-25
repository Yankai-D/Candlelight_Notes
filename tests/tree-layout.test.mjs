import test from 'node:test';
import assert from 'node:assert/strict';
import { layoutTree } from '../src/tree-layout.ts';

test('a short viewport absorbs toolbar height differences before scrolling the crown', () => {
  const counts = [2,4,4,2,2,1,3,2,2,1,1,1,1,2];
  const topics = counts.map((count,i) => ({ id:String(i),label:'Topic '+i,description:'',
    documentIds:Array.from({length:count},(_,j)=>i+'-'+j) }));
  const domains=[{id:'folder',label:'Folder',topics,documentIds:topics.flatMap(t=>t.documentIds)}];
  for (const height of [348,354]) {
    const tree=layoutTree(domains,639,height);
    assert.equal(tree.height,height);
    const leaves=tree.domains[0].boughs.flatMap(b=>b.leaves);
    assert.equal(leaves.length,28);
    assert.ok(leaves.every(l=>l.y>=12 && l.y+21<=tree.crownHeight));
  }
  assert.ok(layoutTree(domains,639,204).height>204);
});

test('tree layout exposes every document at readable size without placeholder categories or a camera', () => {
  const domain = { id: 'ml', label: '机器学习', documentIds: Array.from({ length: 12 }, (_, index) => `paper-${index}`), topics: [] };
  domain.topics = [{ id: 'pending', label: '', description: '', unclassified: true, documentIds: domain.documentIds }];
  for (const width of [290, 360, 700, 1144]) {
    const tree = layoutTree([domain], width, 645);
    const boughs = tree.domains.flatMap(domain => domain.boughs), leaves = boughs.flatMap(bough => bough.leaves);
    assert.deepEqual(leaves.map(leaf => leaf.id), domain.documentIds);
    assert.equal(boughs.some(bough => bough.label), false);
    for (const leaf of leaves) {
      assert.ok(leaf.x >= 0 && leaf.x + leaf.width <= width, `Leaf ${leaf.id} lies inside ${width}px width`);
      assert.ok(leaf.y >= 24 && leaf.y + 52 < tree.root.y, `Leaf ${leaf.id} lies above the roots`);
    }
  }
});

test('classified branches retain their labels while large topics unfold all their leaves', () => {
  const domains = [{ id: 'ml', label: '机器学习', documentIds: Array.from({ length: 11 }, (_, i) => String(i)),
    topics: [{ id: 'training', label: '训练与优化', description: '', documentIds: ['0','1','2','3','4','5','6','7'] },
      { id: 'architecture', label: '架构', description: '', documentIds: ['8','9','10'] }] }];
  const tree = layoutTree(domains, 1144, 645);
  assert.deepEqual(tree.domains[0].boughs.map(bough => bough.label).filter(Boolean), ['训练与优化', '架构']);
  assert.equal(tree.domains[0].boughs.flatMap(bough => bough.leaves).length, 11);
  assert.equal(tree.height, 645, 'The desktop collection fits the available height without scrolling');
});

test('a very large collection keeps reachable, distinct folder positions and every original leaf',()=>{
  const domains=Array.from({length:20},(_,i)=>{
    const id='folder-'+i, documentIds=Array.from({length:9},(_,j)=>id+'-doc-'+j);
    return {id,label:'A fairly long folder title '+i,documentIds,topics:[{id,label:'Topic '+i,description:'',documentIds}]};
  });
  const tree=layoutTree(domains,620,340);
  assert.ok(tree.crownHeight>340-tree.baseHeight);
  assert.ok(tree.folderHeight<tree.baseHeight);
  assert.deepEqual(tree.domains.flatMap(domain=>domain.boughs.flatMap(branch=>branch.leaves.map(l=>l.id))),domains.flatMap(domain=>domain.documentIds));
  for(const [index,folder] of tree.domains.entries()){
    assert.ok(folder.x>=folder.width/2 && folder.x+folder.width/2<=tree.width);
    for(const other of tree.domains.slice(index+1))assert.ok(folder.y!==other.y || Math.abs(folder.x-other.x)>=(folder.width+other.width)/2);
  }
});
