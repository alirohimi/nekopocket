"""Create a generic, built-in-only SYNTHETIC Shortcut. Sign with macOS shortcuts sign.
Never include a real pairing or token in the downloadable template."""
import pathlib, plistlib, uuid, sys
out=pathlib.Path(sys.argv[1])
production=len(sys.argv)>2 and sys.argv[2]=='prod-test'
endpoint='https://tewaulkfcrakeyedxunj.supabase.co/functions/v1/apple-pay-native/ingest' if production else 'https://xhrggxsbugsjglsyqngx.supabase.co/functions/v1/apple-pay-native/ingest'
environment='production TEST ONLY' if production else 'staging'
request_id='neko-prod-synthetic-test-v1' if production else 'native-synthetic-test-20270101-0001'
merchant='NEKOPOCKET SYNTHETIC TEST' if production else 'SYNTHETIC COFFEE'
def ref(i,name):return {'Type':'ActionOutput','OutputUUID':i,'OutputName':name}
def att(i,name):return {'Value':ref(i,name),'WFSerializationType':'WFTextTokenAttachment'}
def text(s,r=None):
    value={'string':s}
    if r:value['attachmentsByRange']={f'{{{s.index(chr(0xfffc))}, 1}}':r}
    return {'Value':value,'WFSerializationType':'WFTextTokenString'}
def item(k,v,typ=0):return {'WFItemType':typ,'WFKey':text(k),'WFValue':v if isinstance(v,dict) else text(str(v))}
def fields(items):return {'WFSerializationType':'WFDictionaryFieldValue','Value':{'WFDictionaryFieldValueItems':items}}
def make(name,params,output=None):
    i=str(uuid.uuid4()).upper()
    if output:params={**params,'UUID':i,'CustomOutputName':output}
    actions.append({'WFWorkflowActionIdentifier':'is.workflow.actions.'+name,'WFWorkflowActionParameters':params})
    return i
actions=[]
make('comment',{'WFCommentActionText':f'NEKOPOCKET {environment.upper()} SIMULATION ONLY. Sends synthetic RM15 to your opted-in NekoPocket test inbox. No Wallet access or real purchase. No third-party actions. Paste the test setup from your {environment} website once; never share a configured copy.'})
config=make('gettext',{'WFTextActionText':'{}'},'Pairing setup')
dict_id=make('detect.dictionary',{'WFInput':att(config,'Pairing setup')},'Pairing dictionary')
device=make('getvalueforkey',{'WFDictionaryKey':'deviceId','WFInput':att(dict_id,'Pairing dictionary')},'Device ID')
token=make('getvalueforkey',{'WFDictionaryKey':'writeToken','WFInput':att(dict_id,'Pairing dictionary')},'Write token')
alias=make('getvalueforkey',{'WFDictionaryKey':'accountAlias','WFInput':att(dict_id,'Pairing dictionary')},'Account nickname')
response=make('downloadurl',{'WFURL':endpoint,'WFHTTPMethod':'POST','WFHTTPBodyType':'JSON','ShowHeaders':True,'WFHTTPHeaders':fields([item('Content-Type','application/json'),item('Authorization',text('Bearer \ufffc',ref(token,'Write token'))),item('X-Neko-Device',text('\ufffc',ref(device,'Device ID')))]),'WFJSONValues':fields([item('version','1',3),item('requestId',request_id),item('merchant',merchant),item('accountAlias',text('\ufffc',ref(alias,'Account nickname'))),item('amount','15.00'),item('currency','MYR'),item('timestamp','2027-01-01T11:30:00+08:00')])},'Capture response')
make('showresult',{'Text':text('\ufffc',ref(response,'Capture response'))})
shortcut={'WFWorkflowName':('NekoPocket Native Capture — Production Test' if production else 'NekoPocket Native Capture — Test'),'WFWorkflowClientVersion':'5206.0.6.501','WFWorkflowMinimumClientVersion':900,'WFWorkflowMinimumClientVersionString':'900','WFWorkflowIcon':{'WFWorkflowIconStartColor':431817727,'WFWorkflowIconGlyphNumber':59511},'WFWorkflowTypes':[],'WFWorkflowInputContentItemClasses':[],'WFWorkflowActions':actions,'WFWorkflowImportQuestions':[{'Category':'Parameter','ActionIndex':1,'ParameterKey':'WFTextActionText','Text':f'Paste the test setup copied from NekoPocket {environment}.','DefaultValue':'{}'}]}
raw=plistlib.dumps(shortcut,fmt=plistlib.FMT_BINARY)
assert all(a['WFWorkflowActionIdentifier'].startswith('is.workflow.actions.') for a in actions)
assert plistlib.loads(raw)==shortcut
out.write_bytes(raw)
print(f'Created {len(actions)} built-in-only actions; generic empty setup; dummy transaction only.')
