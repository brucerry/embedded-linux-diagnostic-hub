// Included only in the independent public-readback-witness.cc TU's
// anonymous namespace. No calls into writer, no KTM or registry write.
enum class OrdinaryGenerationWitnessResult { refused, exact_checked, uncertain };

struct PrivateOrdinaryExpected {
    std::wstring root, installation;
    std::optional<PublicImage> public_image;
    bool prefix_present = false, scope_present = false;
    std::optional<std::string> head;
    std::vector<std::pair<std::wstring,std::string>> receipts;
};
struct PrivateOrdinaryAnchors {
    HKEY software=nullptr, prefix=nullptr, scope=nullptr, installation=nullptr;
    std::array<HKEY,kDraftGenerationHistoryMax> receipts{};
    std::size_t receipt_count=0;
};
class AdmittedOrdinaryPrivateGeneration final {
    friend class FutureIndependentWitnessAdmission;
    friend class ::diagnostic_hub::windows_registration::FreshBeforeWitnessRole;
    // Independently reconstruct expected state from original durable intent,
    // held canonical bytes and native SHA checks. NEVER producer receipt
    // assertion or unqualified public image alone. Actual admission absent.
    AdmittedOrdinaryPrivateGeneration(PrivateOrdinaryExpected e, PrivateOrdinaryAnchors a)
        : expected_(std::move(e)), anchors_(std::move(a)) {}
    PrivateOrdinaryExpected expected_;
    PrivateOrdinaryAnchors anchors_;
public:
    AdmittedOrdinaryPrivateGeneration(const AdmittedOrdinaryPrivateGeneration&)=delete;
    AdmittedOrdinaryPrivateGeneration& operator=(const AdmittedOrdinaryPrivateGeneration&)=delete;
    const PrivateOrdinaryExpected& expected() const {return expected_;}
    const PrivateOrdinaryAnchors& anchors() const {return anchors_;}
};

enum class WitnessPrivateValue { schema, head, receipt };
std::wstring_view witness_private_name(WitnessPrivateValue v) {
    switch(v){
        case WitnessPrivateValue::schema:return kPrivateScopeSchemaName;
        case WitnessPrivateValue::head:return kPrivateHeadName;
        case WitnessPrivateValue::receipt:return kPrivateReceiptName;
    }
    return {};
}
bool witness_private_bytes(WitnessPrivateValue kind,std::string_view value) {
    if(value.empty())return false;
    switch(kind){
        case WitnessPrivateValue::schema:return value==kPrivateScopeSchemaV1;
        case WitnessPrivateValue::head:return value.size()<=kGenerationHeadMax;
        case WitnessPrivateValue::receipt:return value.size()<=kGenerationReceiptMax;
    }
    return false;
}
bool observe_ordinary_private_value(HKEY h,WitnessPrivateValue kind,std::string_view expected,
                                    std::optional<DWORD> children) {
    if(!exact_ordinary_nonlink(h)||!witness_private_bytes(kind,expected))return false;
    DWORD c=0,v=0,maxName=0,maxBytes=0;
    FILETIME before{},after{};
    if(RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&c,nullptr,nullptr,&v,&maxName,&maxBytes,nullptr,&before)
            !=ERROR_SUCCESS||v!=1||maxName>kMaxPublicNameUnits||
        maxBytes>expected.size()||(children&&c!=*children))return false;
    // Enumerate exact value name and type/byte metadata before independent
    // exact fixed name data read. Unknown/default/extra/alternate type refuse.
    std::array<wchar_t,kMaxPublicNameUnits+1> name{};
    DWORD nameLength=static_cast<DWORD>(name.size()),type=0,bytes=0;
    const auto wanted_name=witness_private_name(kind);
    if(RegEnumValueW(h,0,name.data(),&nameLength,nullptr,&type,nullptr,&bytes)!=ERROR_SUCCESS||
        !nameLength||nameLength>=name.size()||std::wstring_view(name.data(),nameLength)!=wanted_name||
        type!=REG_BINARY||bytes!=expected.size())return false;
    std::array<BYTE,kGenerationReceiptMax> observed{};
    bytes=static_cast<DWORD>(observed.size());type=0;
    if(RegQueryValueExW(h,wanted_name.data(),nullptr,&type,observed.data(),&bytes)!=ERROR_SUCCESS||
        type!=REG_BINARY||bytes!=expected.size()||
        std::memcmp(observed.data(),expected.data(),expected.size())!=0)return false;
    DWORD afterC=0,afterV=0;
    return RegQueryInfoKeyW(h,nullptr,nullptr,nullptr,&afterC,nullptr,nullptr,&afterV,nullptr,nullptr,nullptr,&after)
        ==ERROR_SUCCESS&&afterC==c&&afterV==1&&CompareFileTime(&before,&after)==0&&exact_ordinary_nonlink(h);
}
bool observe_ordinary_receipt_names(HKEY installation,const PrivateOrdinaryExpected& e) {
    if(!exact_ordinary_nonlink(installation)||e.receipts.empty()||
        e.receipts.size()>kDraftGenerationHistoryMax)return false;
    DWORD subkeys=0,values=0,maxName=0;
    FILETIME first{},last{};
    if(RegQueryInfoKeyW(installation,nullptr,nullptr,nullptr,&subkeys,&maxName,nullptr,
                      &values,nullptr,nullptr,nullptr,&first)!=ERROR_SUCCESS||
        subkeys!=e.receipts.size()||values!=1||maxName>36)return false;
    std::array<bool,kDraftGenerationHistoryMax> seen{};
    for(DWORD n=0;n<subkeys;++n){
        std::array<wchar_t,37> name{};
        DWORD length=static_cast<DWORD>(name.size());
        if(RegEnumKeyExW(installation,n,name.data(),&length,nullptr,nullptr,nullptr,nullptr)!=ERROR_SUCCESS||
            length!=36||length>=name.size())return false;
        const std::wstring_view actual(name.data(),length);
        if(!uuid_v4(actual))return false;
        std::size_t index=0;
        for(;index<e.receipts.size();++index)
            if(actual==std::wstring_view(e.receipts[index].first))break;
        if(index==e.receipts.size()||seen[index])return false;
        seen[index]=true;
    }
    for(std::size_t i=0;i<e.receipts.size();++i)if(!seen[i])return false;
    DWORD afterC=0,afterV=0;
    return RegQueryInfoKeyW(installation,nullptr,nullptr,nullptr,&afterC,nullptr,nullptr,
                          &afterV,nullptr,nullptr,nullptr,&last)==ERROR_SUCCESS&&
        afterC==subkeys&&afterV==1&&CompareFileTime(&first,&last)==0&&exact_ordinary_nonlink(installation);
}

bool bind_ordinary_generation(OrdinaryGenerationKeys& shared,
    const AdmittedOrdinaryPrivateGeneration& p,const AdmittedOrdinaryPublicWitness& pub) {
    const auto& e=p.expected();const auto& a=p.anchors();
    if(e.root!=pub.root()||e.installation!=pub.installation()||
        e.public_image!=pub.expected()||!lexical_root(e.root)||!uuid_v4(e.installation)||
        !a.software||!pub.ordinary_parent()||(e.prefix_present!=(a.prefix!=nullptr))||
        (e.scope_present!=(a.scope!=nullptr))||(!a.prefix&&a.scope)||
        (!a.scope&&a.installation)||(e.head.has_value()!=(a.installation!=nullptr))||
        (e.head.has_value()!=!e.receipts.empty())||
        (e.public_image&&!e.head)||
        (e.head&&!witness_private_bytes(WitnessPrivateValue::head,*e.head))||
        a.receipt_count!=e.receipts.size()||a.receipt_count>kDraftGenerationHistoryMax)
        return false;
    std::array<HKEY,kDraftGenerationHistoryMax+8> all{};
    std::size_t n=0;
    all[n++]=pub.ordinary_parent();all[n++]=a.software;all[n++]=a.prefix;
    all[n++]=a.scope;all[n++]=a.installation;
    for(std::size_t i=0;i<a.receipts.size();++i){
        if(i<a.receipt_count){
            if(!a.receipts[i]||!uuid_v4(e.receipts[i].first)||
                !witness_private_bytes(WitnessPrivateValue::receipt,e.receipts[i].second))return false;
            all[n++]=a.receipts[i];
        }else if(a.receipts[i])return false;
    }
    return shared.bind(all.data(),n);
}

OrdinaryGenerationWitnessResult ordinary_expected_absence(
    OrdinaryGenerationKeys& shared,HKEY parent,const std::wstring& name) {
    if(!shared.ready()||!shared.has(parent)||shared.private_absence_child){
        shared.uncertain=true;return OrdinaryGenerationWitnessResult::uncertain;
    }
    if(!exact_ordinary_nonlink(parent))return OrdinaryGenerationWitnessResult::refused;
    HKEY raw=nullptr;
    const auto rc=RegOpenKeyExW(parent,name.c_str(),REG_OPTION_OPEN_LINK,kOrdinaryAccess,&raw);
    if(!shared.record(shared.private_absence_child,raw)||
        (rc==ERROR_SUCCESS?!shared.private_absence_child:shared.private_absence_child!=nullptr)){
        shared.uncertain=true;return OrdinaryGenerationWitnessResult::uncertain;
    }
    // A found key is retained and refused, never read or changed. Only exact
    // named absence under independently admitted held ancestor qualifies.
    return rc==ERROR_FILE_NOT_FOUND?OrdinaryGenerationWitnessResult::exact_checked:
        OrdinaryGenerationWitnessResult::refused;
}

OrdinaryGenerationWitnessResult observe_private_ordinary_once(
    const AdmittedOrdinaryPrivateGeneration& p,OrdinaryGenerationKeys& shared) {
    const auto& e=p.expected();const auto& a=p.anchors();
    if(!shared.ready()||!exact_ordinary_nonlink(a.software))return OrdinaryGenerationWitnessResult::refused;
    if(!a.prefix)return ordinary_expected_absence(shared,a.software,L"DiagnosticHub");
    if(!exact_ordinary_nonlink(a.prefix))return OrdinaryGenerationWitnessResult::refused;
    if(!a.scope)return ordinary_expected_absence(shared,a.prefix,std::wstring(kPrivateScopeName));
    if(!observe_ordinary_private_value(a.scope,WitnessPrivateValue::schema,kPrivateScopeSchemaV1,std::nullopt))
        return OrdinaryGenerationWitnessResult::refused;
    if(!a.installation)return ordinary_expected_absence(shared,a.scope,e.installation);
    if(!e.head||!observe_ordinary_private_value(a.installation,WitnessPrivateValue::head,*e.head,
        static_cast<DWORD>(a.receipt_count))||!observe_ordinary_receipt_names(a.installation,e))
        return OrdinaryGenerationWitnessResult::refused;
    for(std::size_t n=0;n<a.receipt_count;++n)
        if(!observe_ordinary_private_value(a.receipts[n],WitnessPrivateValue::receipt,
            e.receipts[n].second,DWORD{0}))return OrdinaryGenerationWitnessResult::refused;
    if(!observe_ordinary_private_value(a.installation,WitnessPrivateValue::head,*e.head,
        static_cast<DWORD>(a.receipt_count))||!observe_ordinary_receipt_names(a.installation,e))
        return OrdinaryGenerationWitnessResult::refused;
    return OrdinaryGenerationWitnessResult::exact_checked;
}

[[maybe_unused]] OrdinaryGenerationWitnessResult observe_generation_ordinary_once(
    const AdmittedOrdinaryPrivateGeneration& p,const AdmittedOrdinaryPublicWitness& pub,
    OrdinaryGenerationKeys& shared) {
    if(!bind_ordinary_generation(shared,p,pub))
        return shared.uncertain?OrdinaryGenerationWitnessResult::uncertain:
            OrdinaryGenerationWitnessResult::refused;
    OrdinaryPublicLedger public_ledger(shared);
    const auto public_result=observe_public_once(pub,public_ledger);
    if(public_result==WitnessPublic::uncertain||shared.uncertain)
        return OrdinaryGenerationWitnessResult::uncertain;
    if(public_result!=(pub.expected()?WitnessPublic::exact_present:WitnessPublic::exact_absent))
        return OrdinaryGenerationWitnessResult::refused;
    const auto private_result=observe_private_ordinary_once(p,shared);
    if(private_result!=OrdinaryGenerationWitnessResult::exact_checked)return private_result;
    if(pub.expected()){
        if(!exact_ordinary_image(shared.public_child,*pub.expected()))
            return OrdinaryGenerationWitnessResult::refused;
    }else{
        const auto name=public_child_name(pub.installation());
        if(!name||!shared.ready()||shared.public_child||!exact_ordinary_nonlink(pub.ordinary_parent()))
            return OrdinaryGenerationWitnessResult::refused;
        HKEY raw=nullptr;
        const auto rc=RegOpenKeyExW(pub.ordinary_parent(),name->c_str(),
                                    REG_OPTION_OPEN_LINK,kOrdinaryAccess,&raw);
        if(!shared.record(shared.public_child,raw)||
            (rc==ERROR_SUCCESS?!shared.public_child:shared.public_child!=nullptr)){
            shared.uncertain=true;return OrdinaryGenerationWitnessResult::uncertain;
        }
        if(rc!=ERROR_FILE_NOT_FOUND)return OrdinaryGenerationWitnessResult::refused;
    }
    if(p.expected().head&&!observe_ordinary_private_value(p.anchors().installation,
        WitnessPrivateValue::head,*p.expected().head,static_cast<DWORD>(p.anchors().receipt_count)))
        return OrdinaryGenerationWitnessResult::refused;
    // Close acquired ordinary handles only on known local ledger. Caller
    // must close all borrowed ordinary anchors, prove normal witness process/
    // streams and same physical root/lock/authority; complete actual expected
    // raw digest/source selection independent of writer remains compulsory.
    if(!shared.close_known_acquired_once())return OrdinaryGenerationWitnessResult::uncertain;
    return OrdinaryGenerationWitnessResult::exact_checked;
}
