"""Author NekoPocket native Wallet input receiver for iOS 26/27. No embedded
credentials or card/pass selection. Add iOS Wallet trigger once, then Run Shortcut
with Transaction input; legacy iOS uses the Wallet personal automation input.
The public Econumo iOS 27 plist proves the native Merchant / WFCurrencyAmount
property serialization. We use NekoPocket's own bounded write-only protocol.
Sign generated binary with official macOS shortcuts sign. Not a device-UAT claim.
"""
import pathlib, plistlib, uuid, sys
out=pathlib.Path(sys.argv[1]); mode=sys.argv[2]
assert mode in ('staging','production')
endpoint={'staging':'https://xhrggxsbugsjglsyqngx.supabase.co','production':'https://tewaulkfcrakeyedxunj.supabase.co'}[mode]+'/functions/v1/apple-pay-live/ingest'
marker='\ufffc'
def uid():return str(uuid.uuid4()).upper()
def ref(output,name):return {'Type':'ActionOutput','OutputUUID':output,'OutputName':name}
def att(value):return {'Value':value,'WFSerializationType':'WFTextTokenAttachment'}
def prop(name,currency=False):
    aggs=[]
    if currency:aggs.append({'Type':'WFCoercionVariableAggrandizement','CoercionItemClass':'WFCurrencyAmountContentItem'})
    aggs.append({'Type':'WFPropertyVariableAggrandizement','PropertyName':name})
    return {'Type':'ExtensionInput','Aggrandizements':aggs}
def text(value,*refs):
    indexes=[i for i,c in enumerate(value) if c==marker];assert len(indexes)==len(refs)
    data={'string':value}
    if refs:data['attachmentsByRange']={f'{{{i}, 1}}':r for i,r in zip(indexes,refs)}
    return {'Value':data,'WFSerializationType':'WFTextTokenString'}
def item(key,value,typ=0):return {'WFItemType':typ,'WFKey':text(key),'WFValue':value if isinstance(value,dict) else text(str(value))}
def fields(values):return {'WFSerializationType':'WFDictionaryFieldValue','Value':{'WFDictionaryFieldValueItems':values}}
actions=[]
def make(name,params,output=None):
    if output:
        i=uid();params={**params,'UUID':i,'CustomOutputName':output}
    else:i=None
    actions.append({'WFWorkflowActionIdentifier':'is.workflow.actions.'+name,'WFWorkflowActionParameters':params});return ref(i,output) if i else None
def stop_if_empty(value):
    group=uid(); make('conditional',{'GroupingIdentifier':group,'WFCondition':101,'WFControlFlowMode':0,'WFInput':{'Type':'Variable','Variable':att(value)}})
    make('exit',{});make('conditional',{'GroupingIdentifier':group,'WFControlFlowMode':2})
make('comment',{'WFCommentActionText':'NekoPocket Apple Pay. This Shortcut only submits selected payment fields from Wallet Transaction input and a one-time write-only connection. Do not share a configured copy. Select one card per connection. Running manually without Wallet input does nothing. A captured payment is pending until matched to statement evidence. No card number or bank credentials. '+mode.upper()+' candidate.'})
setup=make('gettext',{'WFTextActionText':'{}'},'Private pairing setup')
conf=make('detect.dictionary',{'WFInput':att(setup)},'Pairing settings')
device=make('getvalueforkey',{'WFDictionaryKey':'deviceId','WFInput':att(conf)},'Device ID')
key=make('getvalueforkey',{'WFDictionaryKey':'writeToken','WFInput':att(conf)},'Write token')
alias=make('getvalueforkey',{'WFDictionaryKey':'accountAlias','WFInput':att(conf)},'Account nickname')
for r in (device,key,alias):stop_if_empty(r)
merchant=make('gettext',{'WFTextActionText':text(marker,prop('Merchant'))},'Merchant')
amount=make('gettext',{'WFTextActionText':text(marker,prop('Currency Amount',True))},'Amount')
currency=make('gettext',{'WFTextActionText':text(marker,prop('Currency Code',True))},'Currency code')
for r in (merchant,amount,currency):stop_if_empty(r)
# Current Date is observation time, not a fabricated historical bank transaction date.
timestamp=make('format.date',{'WFDate':text(marker,{'Type':'CurrentDate'}),'WFDateFormatStyle':'ISO 8601','WFISO8601IncludeTime':True},'Observed time')
a=make('number.random',{'WFRandomNumberMinimum':100000000,'WFRandomNumberMaximum':999999999},'Nonce one')
b=make('number.random',{'WFRandomNumberMinimum':100000000,'WFRandomNumberMaximum':999999999},'Nonce two')
seed=make('gettext',{'WFTextActionText':text(marker+'|'+marker+'|'+marker,timestamp,a,b)},'Event nonce')
request=make('hash',{'WFInput':att(seed),'WFHashType':'SHA256'},'Event reference')
make('downloadurl',{'WFURL':endpoint,'WFHTTPMethod':'POST','WFHTTPBodyType':'JSON','ShowHeaders':True,'WFHTTPHeaders':fields([item('Content-Type','application/json'),item('Authorization',text('Bearer '+marker,key)),item('X-Neko-Device',text(marker,device))]),'WFJSONValues':fields([item('version','1',3),item('requestId',text(marker,request)),item('merchant',text(marker,merchant)),item('accountAlias',text(marker,alias)),item('amount',text(marker,amount)),item('currency',text(marker,currency)),item('timestamp',text(marker,timestamp))])},'Capture response')
# No Show Result, no external integrations and no live data in the signed artifact.
shortcut={'WFWorkflowName':('NekoPocket Apple Pay' if mode=='production' else 'NekoPocket Apple Pay Staging'),'WFWorkflowClientVersion':'2700.0.4','WFWorkflowMinimumClientVersion':900,'WFWorkflowMinimumClientVersionString':'900','WFWorkflowHasShortcutInputVariables':True,'WFWorkflowHasOutputFallback':False,'WFWorkflowIcon':{'WFWorkflowIconStartColor':431817727,'WFWorkflowIconGlyphNumber':59511},'WFWorkflowTypes':[],'WFWorkflowInputContentItemClasses':['WFStringContentItem','WFGenericFileContentItem','WFAppStoreAppContentItem','WFDateContentItem','WFURLContentItem'],'WFWorkflowOutputContentItemClasses':[],'WFWorkflowActions':actions,'WFWorkflowImportQuestions':[{'Category':'Parameter','ActionIndex':1,'ParameterKey':'WFTextActionText','Text':f'Paste your private {mode} connection setup from NekoPocket. Never share the configured Shortcut.','DefaultValue':'{}'}]}
raw=plistlib.dumps(shortcut,fmt=plistlib.FMT_BINARY);assert plistlib.loads(raw)==shortcut
out.write_bytes(raw);print('Created',len(actions),'built-in actions, exact endpoint, empty setup, dynamic Wallet input')
