import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../../'+p, import.meta.url),'utf8');

test('C01–C06 in order, C07 separate, no approval by navigation',()=>{
  const view=read('components/OnboardingStepper.tsx');
  assert.deepEqual([...view.matchAll(/\["(C\d\d)"/g)].map(m=>m[1]),['C01','C02','C03','C04','C05','C06']);
  assert.match(view,/<\/ol>[\s\S]*<h3>C07/);
  assert.doesNotMatch(view,/ONBOARDING_STEPS|approved|currentIndex/);
});
for (const path of ['app/onboarding/start/page.tsx','app/onboarding/page.tsx']) {
  test(path+' uses only the shared guide',()=>{
    const page=read(path);
    assert.equal(page.match(/<OnboardingStepper\s*\/>/g)?.length,1);
    assert.doesNotMatch(page,/CERTIFICATE_CHAIN|START_BOUNDARIES/);
  });
}
