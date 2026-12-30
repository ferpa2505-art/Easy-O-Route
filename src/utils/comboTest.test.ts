import { findPipelineCombos, testCombos } from './comboTest';

describe('testCombos', () => {
  it('reports each combo as working or failing based on a real request', async () => {
    const results = await testCombos([{ name: 'ok' }, { name: 'quebrado' }], async model =>
      model === 'ok' ? { status: 200 } : { status: 429, message: 'sem cota' }
    );
    expect(results).toEqual([
      { combo: 'ok', ok: true, detail: 'respondeu' },
      { combo: 'quebrado', ok: false, detail: 'HTTP 429: sem cota' },
    ]);
  });

  it('turns a thrown error (timeout, refused) into a failure and keeps going', async () => {
    const results = await testCombos([{ name: 'a' }, { id: 'b' }], async model => {
      if (model === 'a') throw new Error('timeout');
      return { status: 200 };
    });
    expect(results.map(r => [r.combo, r.ok, r.detail])).toEqual([
      ['a', false, 'timeout'],
      ['b', true, 'respondeu'],
    ]);
  });
});

describe('findPipelineCombos', () => {
  it('lists combos whose strategy chains every step', () => {
    expect(findPipelineCombos([{ name: 'x', strategy: 'pipeline' }, { name: 'y', strategy: 'priority' }])).toEqual(['x']);
  });
});
