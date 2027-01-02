import {describe,it,expect} from 'vitest';
import { recoveredFinancialData } from '../src/components/VaultArchives';
import { emptyVault } from '../src/domain/seed';
describe('archive recovery export',()=>{
 it('keeps financial records and does not export AI credentials, capture keys, or private chat',()=>{
  const v={...emptyVault(),llmKey:'SECRET_AI',nativeCapturePairings:[{writeToken:'SECRET_CAPTURE'}],coachLog:[{text:'SECRET_CHAT'}],prefs:{private:'SECRET_PREF'},salary:{monthly:1234}};
  const result=recoveredFinancialData(v as never);
  expect(result.salary).toEqual({monthly:1234});
  expect(JSON.stringify(result)).not.toContain('SECRET_');
 });
});
