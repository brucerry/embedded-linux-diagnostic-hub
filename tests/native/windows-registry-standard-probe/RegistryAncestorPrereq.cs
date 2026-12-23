// Read-only exact ordinary HKCU ancestor admission diagnostic. No mutation or transaction import.
using System;
using System.Runtime.InteropServices;
public static class RegistryAncestorPrereq {
  private const int SUCCESS=0, FILE_NOT_FOUND=2, PATH_NOT_FOUND=3, ACCESS_DENIED=5;
  private const uint KEY_READ=0x20019, KEY_QUERY_VALUE=0x1, KEY_ENUMERATE_SUB_KEYS=0x8,
    KEY_WOW64_64KEY=0x100, KEY_CREATE_SUB_KEY=0x4, REG_OPTION_OPEN_LINK=0x8;
  private static readonly string[] Parts={"Software","Microsoft","Windows","CurrentVersion","Uninstall"};
  private static bool invoked;
  [DllImport("advapi32.dll",ExactSpelling=true)]
  private static extern int RegOpenCurrentUser(uint samDesired,out IntPtr phkResult);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  private static extern int RegOpenKeyExW(IntPtr hKey,string lpSubKey,uint ulOptions,uint samDesired,out IntPtr phkResult);
  [DllImport("advapi32.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
  private static extern int RegQueryValueExW(IntPtr hKey,string lpValueName,IntPtr lpReserved,out uint lpType,IntPtr lpData,ref uint lpcbData);
  [DllImport("advapi32.dll",ExactSpelling=true)]
  private static extern int RegCloseKey(IntPtr hKey);
  private static string OpenRefusal(string prefix,int status){
    if(status==FILE_NOT_FOUND||status==PATH_NOT_FOUND)return prefix+"-open-missing";
    if(status==ACCESS_DENIED)return prefix+"-open-denied";
    return prefix+"-open-other";
  }
  private static string LinkRefusal(string prefix,int status){
    if(status==SUCCESS)return prefix+"-link-present";
    if(status==ACCESS_DENIED)return prefix+"-link-denied";
    return prefix+"-link-other";
  }
  private static uint Access(int i){
    return KEY_QUERY_VALUE|KEY_ENUMERATE_SUB_KEYS|KEY_WOW64_64KEY|(i==Parts.Length-1?KEY_CREATE_SUB_KEY:0u);
  }
  public static void SelfTest(){
    if(KEY_READ!=0x20019||REG_OPTION_OPEN_LINK!=8||Parts.Length!=5)throw new InvalidOperationException("Prerequisite controls");
    for(int i=0;i<Parts.Length;i++){
      if(Access(i)!=(i==4?0x10du:0x109u))throw new InvalidOperationException("Prerequisite access");
      string prefix="ancestor"+(i+1).ToString(System.Globalization.CultureInfo.InvariantCulture);
      if(OpenRefusal(prefix,2)!=prefix+"-open-missing"||OpenRefusal(prefix,3)!=prefix+"-open-missing"||
         OpenRefusal(prefix,5)!=prefix+"-open-denied"||OpenRefusal(prefix,999)!=prefix+"-open-other"||
         LinkRefusal(prefix,0)!=prefix+"-link-present"||LinkRefusal(prefix,5)!=prefix+"-link-denied"||
         LinkRefusal(prefix,999)!=prefix+"-link-other")throw new InvalidOperationException("Prerequisite categories");
    }
  }
  // Caller must already have admitted the exact fresh standard-user token/profile and parent GO.
  // Requests exact original access, including final create permission without exercising it.
  // No arbitrary argument, no registry data buffer, no mutation route, no retry.
  public static string Probe(){
    if(invoked)return "repeat";invoked=true;
    var held=new IntPtr[Parts.Length+1];string result="transport";
    try{
      IntPtr opened;
      int status=RegOpenCurrentUser(KEY_READ,out opened);
      if(status!=SUCCESS||opened==IntPtr.Zero){result=OpenRefusal("hkcu",status);}
      else{
        held[0]=opened;result="present";
        for(int i=0;i<Parts.Length;i++){
          string prefix="ancestor"+(i+1).ToString(System.Globalization.CultureInfo.InvariantCulture);
          status=RegOpenKeyExW(held[i],Parts[i],REG_OPTION_OPEN_LINK,Access(i),out opened);
          if(status!=SUCCESS||opened==IntPtr.Zero){result=OpenRefusal(prefix,status);break;}
          bool duplicate=false;
          for(int j=0;j<=i;j++)if(held[j]==opened){duplicate=true;break;}
          if(duplicate){result="transport";break;}
          held[i+1]=opened;
          uint type=0,size=0;
          status=RegQueryValueExW(opened,"SymbolicLinkValue",IntPtr.Zero,out type,IntPtr.Zero,ref size);
          if(status!=FILE_NOT_FOUND){result=LinkRefusal(prefix,status);break;}
        }
      }
    }catch{result="transport";}
    finally{
      // Close only handles known opened successfully. No value or path exposed; no retry.
      for(int i=0;i<held.Length;i++){
        if(held[i]==IntPtr.Zero)continue;
        IntPtr handle=held[i];held[i]=IntPtr.Zero;
        try{if(RegCloseKey(handle)!=SUCCESS)result="close";}catch{result="close";}
      }
    }
    return result;
  }
}
