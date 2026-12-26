/* Landlock ABI9+ process-local controlled Unix stream fixture.
 * Dormant source only. Freestanding Linux x86-64, no libc, no external endpoints.
 * The separately admitted caller supplies /dev/null stdin and bounded output pipes.
 * No arguments, environment reads, privilege, policy installation outside own child,
 * app invocation, host service, network, signal sending, or filesystem mount changes.
 */
#if !defined(HUB_LL_FIXTURE_SOURCE_ADMITTED) || HUB_LL_FIXTURE_SOURCE_ADMITTED != 1
#error Dormant fixture build requires exact peer-reviewed source admission
#endif
#ifndef HUB_LL_FIXTURE_RUNTIME_ADMITTED
#define HUB_LL_FIXTURE_RUNTIME_ADMITTED 0
#endif
#if HUB_LL_FIXTURE_RUNTIME_ADMITTED != 0 && HUB_LL_FIXTURE_RUNTIME_ADMITTED != 1
#error Invalid fixture runtime admission
#endif
typedef unsigned char u8; typedef unsigned short u16; typedef unsigned int u32;
typedef unsigned long u64; typedef long i64;
_Static_assert(sizeof(u16)==2 && sizeof(u32)==4 && sizeof(u64)==8,"x64 ABI");
enum { READ=0, WRITE=1, CLOSE=3, POLL=7, LSEEK=8, RT_SIGPROCMASK=14, GETPID=39, SOCKET=41, CONNECT=42,
 BIND=49, LISTEN=50, GETSOCKNAME=51, GETSOCKOPT=55, FORK=57, EXIT=60, WAIT4=61,
 FCHDIR=81, UMASK=95, GETUID=102, GETGID=104, GETEUID=107, GETEGID=108,
 PRCTL=157, GETDENTS64=217, CLOCK_GETTIME=228, OPENAT=257, MKDIRAT=258, UNLINKAT=263,
 ACCEPT4=288, PIPE2=293, GETRANDOM=318, STATX=332, CLOSE_RANGE=436,
 LL_CREATE=444, LL_RESTRICT=446 };
enum { AF_UNIX_=1, SOCK_STREAM_=1, NONBLOCK=04000, CLOEXEC=02000000,
 DIR=0200000, NOFOLLOW=0400000, PATH=010000000, AT_FDCWD_=-100,
 AT_NOFOLLOW=0x100, AT_EMPTY=0x1000, S_IFMT_=0170000, S_IFDIR_=0040000,
 S_IFSOCK_=0140000, STATX_WANT=0x17ff, STATX_REQUIRED=0x111f,
 SOL_SOCKET_=1, SO_PEERCRED_=17, POLLIN_=1, POLLHUP_=16,
 PR_SET_NNP=38, PR_GET_NNP=39, WNOHANG_=1, SIG_BLOCK_=0, SIGPIPE_=13, GRND_NONBLOCK_=1 };
struct ts { i64 sec,nsec; };
struct sx_time { i64 sec; u32 nsec; int reserve; };
struct sx { u32 mask,blksize; u64 attr; u32 nlink,uid,gid; u16 mode,spare;
 u64 ino,size,blocks,attr_mask;
 struct sx_time atime,btime,ctime,mtime;
 u32 rdev_major,rdev_minor,dev_major,dev_minor; u64 mnt_id; u8 rest[104]; };
struct sa { u16 family; u8 path[108]; };
struct pc { int fd; u16 events,revents; };
struct cred { int pid; u32 uid,gid; };
struct ruleset { u64 fs,net,scope; };
_Static_assert(sizeof(struct sx)==256 && __builtin_offsetof(struct sx,mnt_id)==144,"statx ABI");
_Static_assert(sizeof(struct sa)==110 && __builtin_offsetof(struct sa,path)==2,"sockaddr_un ABI");
_Static_assert(sizeof(struct pc)==8 && sizeof(struct cred)==12 && sizeof(struct ruleset)==24,"struct ABI");

__attribute__((noinline,noclone,used)) static i64 sc(i64 n,i64 a,i64 b,i64 c,i64 d,i64 e,i64 f) {
 register i64 r10 __asm__("r10")=d,r8 __asm__("r8")=e,r9 __asm__("r9")=f;
 i64 v;
 __asm__ volatile("syscall":"=a"(v):"a"(n),"D"(a),"S"(b),"d"(c),"r"(r10),"r"(r8),"r"(r9):"rcx","r11","memory");
 return v;
}
#define P(x) ((i64)(u64)(x))
#define S0(n) sc(n,0,0,0,0,0,0)
#define S1(n,a) sc(n,a,0,0,0,0,0)
#define S2(n,a,b) sc(n,a,b,0,0,0,0)
#define S3(n,a,b,c) sc(n,a,b,c,0,0,0)
#define S4(n,a,b,c,d) sc(n,a,b,c,d,0,0)
#define S5(n,a,b,c,d,e) sc(n,a,b,c,d,e,0)
/* Volatile read preserves the complete fixture body in compile-only ELF. */
__attribute__((used)) static const volatile u32 runtime_admitted=HUB_LL_FIXTURE_RUNTIME_ADMITTED;
static i64 deadline,live_pid;
static u64 blocked_mask;
static unsigned stage=1;
static int tmpfd=-1,dfd=-1,rd=-1;
static char dir_name[48],nonce_hex[33];
static struct sx tmp_id,dir_id;
static struct sa outer_path,outer_abs,inner_path,inner_abs;
static u32 outer_plen,outer_alen,inner_plen,inner_alen;

static void zero(void *p,u64 n) { u8 *q=p; for(u64 i=0;i<n;i++)q[i]=0; }
static u64 lenstr(const char *p){u64 n=0;while(n<108 && p[n])n++;return n;}
static int same(const void *a,const void *b,u64 n){const u8 *x=a,*y=b;for(u64 i=0;i<n;i++)if(x[i]!=y[i])return 0;return 1;}
static int strsame(const char *a,const char *b){u64 n=lenstr(a),m=lenstr(b);return n<108&&n==m&&same(a,b,n);}
__attribute__((noreturn)) static void terminate(int status){S1(EXIT,status);__builtin_trap();}
__attribute__((noreturn)) static void park(void){for(;;)S3(POLL,0,0,-1);}
static i64 ms(void){struct ts t; if(S2(CLOCK_GETTIME,1,P(&t))!=0||t.sec<0||t.sec>0x7fffffffffffL||t.nsec<0||t.nsec>=1000000000)return -1;return t.sec*1000+t.nsec/1000000;}
__attribute__((noreturn,noinline,noclone,used)) static void fail(void){
 /* Known failures are finite exit statuses. Never abandon an unresolved child. */
 if(live_pid>0){
  int st;for(unsigned i=0;i<2000;i++){
   i64 z=S4(WAIT4,live_pid,P(&st),WNOHANG_,0);
   if(z==live_pid){live_pid=0;break;}
   if(z!=0)park();
   i64 n=ms();if(n<0||n>=deadline)park();
   S3(POLL,0,0,10);
  }
  if(live_pid>0)park();
 }
 terminate((stage>=1&&stage<=31)?(int)stage:31);
}
static void need(int v){if(!v)fail();}
__attribute__((noinline,noclone,used)) static void runtime_gate(void){if(runtime_admitted!=1)fail();}
static void bound(void){i64 n=ms();need(n>=0&&n<deadline);}
/* Block only SIGPIPE for this process and its descendants; never unblock or send a signal. */
static void check_sigpipe(void){u64 current=0;need(S4(RT_SIGPROCMASK,SIG_BLOCK_,0,P(&current),8)==0&&current==blocked_mask&&(current&(1UL<<(SIGPIPE_-1))));}
static void block_sigpipe(void){u64 before=0,bit=1UL<<(SIGPIPE_-1);need(S4(RT_SIGPROCMASK,SIG_BLOCK_,0,P(&before),8)==0);need(S4(RT_SIGPROCMASK,SIG_BLOCK_,P(&bit),0,8)==0);blocked_mask=before|bit;check_sigpipe();}
static int fd_ok(i64 r){need(r>=3&&r<=64);return (int)r;}
static void checked_close(int fd){need(fd>=3&&S1(CLOSE,fd)==0);}
static int rem(void){i64 n=ms();need(n>=0&&n<deadline&&deadline-n<=15000);return (int)(deadline-n);}
static void ready(int fd,int listener){
 struct pc p={fd,POLLIN_,0};
 need(S3(POLL,P(&p),1,rem())==1);
 if(listener)need(p.revents==POLLIN_);
 else need((p.revents&(POLLIN_|POLLHUP_))&&!(p.revents&~(POLLIN_|POLLHUP_)));
}
static void empty_queue(int fd){struct pc p={fd,POLLIN_,0};bound();need(S3(POLL,P(&p),1,0)==0&&p.revents==0);}
static void sendbyte(int fd,u8 b){bound();need(S3(WRITE,fd,P(&b),1)==1);}
static void recvbyte(int fd,u8 b){u8 x=0;ready(fd,0);need(S3(READ,fd,P(&x),1)==1&&x==b);}
static void recveof(int fd){u8 x=0;ready(fd,0);need(S3(READ,fd,P(&x),1)==0);}
static void makepipe(int p[2]){need(S2(PIPE2,P(p),NONBLOCK|CLOEXEC)==0&&p[0]>=3&&p[0]<=64&&p[1]>=3&&p[1]<=64&&p[0]!=p[1]);}
static void waitok(void){
 int status;need(live_pid>0);
 for(unsigned i=0;i<2000;i++){
  i64 z=S4(WAIT4,live_pid,P(&status),WNOHANG_,0);
  if(z==live_pid){live_pid=0;need(status==0);return;}
  need(z==0);int left=rem();need(S3(POLL,0,0,left<10?left:10)==0);
 }
 park();
}
static struct sx info(int fd,const char *name,int flags){
 struct sx v;zero(&v,sizeof(v));bound();
 need(S5(STATX,fd,P(name),flags,STATX_WANT,P(&v))==0&&(v.mask&STATX_REQUIRED)==STATX_REQUIRED&&v.ino>0&&v.mnt_id>0);
 return v;
}
static struct sx byfd(int fd){return info(fd,"",AT_NOFOLLOW|AT_EMPTY);}
static struct sx byname(int fd,const char *name){return info(fd,name,AT_NOFOLLOW);}
static int id_eq(const struct sx *a,const struct sx *b){
 return a->dev_major==b->dev_major&&a->dev_minor==b->dev_minor&&a->ino==b->ino&&a->mnt_id==b->mnt_id&&a->mode==b->mode&&a->uid==b->uid&&a->gid==b->gid;
}
static int same_mount(const struct sx *a,const struct sx *b){return a->dev_major==b->dev_major&&a->dev_minor==b->dev_minor&&a->mnt_id==b->mnt_id;}
static void dir_check(void){
 struct sx a=byfd(dfd),b=byfd(rd),c=byname(tmpfd,dir_name),d=byfd(tmpfd),t=byname(AT_FDCWD_,"/tmp");
 need(id_eq(&a,&dir_id)&&id_eq(&b,&dir_id)&&id_eq(&c,&dir_id)&&id_eq(&d,&tmp_id)&&id_eq(&t,&tmp_id)&&same_mount(&a,&tmp_id));
}
static struct sx socket_name(const char *name){
 struct sx s=byname(dfd,name);
 need(s.mode==(S_IFSOCK_|0700)&&s.uid==1000&&s.gid==1000&&s.nlink==1&&same_mount(&s,&dir_id));
 return s;
}
static u16 read16(const u8 *p){return (u16)(p[0]|((u16)p[1]<<8));}
static u64 read64(const u8 *p){u64 v=0;for(unsigned i=0;i<8;i++)v|=(u64)p[i]<<(8*i);return v;}
static void roster(int final,const struct sx *op,const struct sx *ip){
 unsigned seen=0;u8 buf[1024];
 dir_check(); if(final)need(S3(LSEEK,rd,0,0)==0);
 for(unsigned round=0;round<4;round++){
  zero(buf,sizeof(buf));bound();i64 n=S3(GETDENTS64,rd,P(buf),sizeof(buf));need(n>=0&&n<=(i64)sizeof(buf));
  if(n==0){need(seen==(final?15u:3u));dir_check();return;}
  u64 at=0;
  while(at<(u64)n){
   need((u64)n-at>=20);u16 rec=read16(buf+at+16);need(rec>=24&&(rec&7)==0&&rec<=(u64)n-at);
   u8 type=buf[at+18];const char *name=(const char *)(buf+at+19);u64 cap=rec-19,k=0;
   while(k<cap&&name[k]){k++;}
   need(k<cap&&k>0&&k<=16);
   unsigned bit=0;u64 ino=read64(buf+at);
   if(strsame(name,".")){bit=1;need(type==4&&ino==dir_id.ino);}
   else if(strsame(name,"..")){bit=2;need(type==4&&ino==tmp_id.ino);}
   else if(final&&strsame(name,"outer.sock")){bit=4;need(type==12&&op&&ino==op->ino);}
   else if(final&&strsame(name,"inner.sock")){bit=8;need(type==12&&ip&&ino==ip->ino);}
   need(bit&&!(seen&bit));seen|=bit;at+=rec;
  }
  need(at==(u64)n);
 }
 fail();
}
static void add(char *dst,u64 *n,const char *src,u64 cap){
 u64 m=lenstr(src);need(m<108&&*n+m<cap);
 for(u64 i=0;i<m;i++){dst[(*n)++]=src[i];}
 dst[*n]=0;
}
static void pathaddr(struct sa *a,u32 *n,const char *name){
 zero(a,sizeof(*a));a->family=AF_UNIX_;u64 k=0;add((char *)a->path,&k,name,sizeof(a->path));*n=(u32)(2+k+1);
}
static void absaddr(struct sa *a,u32 *n,const char *suffix){
 zero(a,sizeof(*a));a->family=AF_UNIX_;u64 k=1;add((char *)a->path,&k,"hubll-",sizeof(a->path));add((char *)a->path,&k,nonce_hex,sizeof(a->path));add((char *)a->path,&k,suffix,sizeof(a->path));*n=(u32)(2+k);
}
static int socknew(void){bound();return fd_ok(S3(SOCKET,AF_UNIX_,SOCK_STREAM_|NONBLOCK|CLOEXEC,0));}
static void sockname(int fd,const struct sa *expect,u32 len){
 struct sa s;zero(&s,sizeof(s));u32 n=sizeof(s);
 need(S3(GETSOCKNAME,fd,P(&s),P(&n))==0&&n==len&&same(&s,expect,len));
}
static int listener(const struct sa *addr,u32 n){
 int fd=socknew();need(S3(BIND,fd,P(addr),n)==0);sockname(fd,addr,n);need(S2(LISTEN,fd,4)==0);return fd;
}
static void connect_byte(const struct sa *addr,u32 n,u8 tag){
 int fd=socknew();i64 z=S3(CONNECT,fd,P(addr),n);if(z!=0){checked_close(fd);fail();}
 sendbyte(fd,tag);checked_close(fd);
}
static void deny(const struct sa *addr,u32 n,i64 exact){
 int fd=socknew();i64 z=S3(CONNECT,fd,P(addr),n);checked_close(fd);need(z==exact);
}
static void accept_byte(int listener_fd,i64 pid,u8 tag){
 ready(listener_fd,1);int fd=fd_ok(S4(ACCEPT4,listener_fd,0,0,NONBLOCK|CLOEXEC));
 struct cred c;zero(&c,sizeof(c));u32 n=sizeof(c);
 need(S5(GETSOCKOPT,fd,SOL_SOCKET_,SO_PEERCRED_,P(&c),P(&n))==0&&n==12&&c.pid==pid&&c.uid==1000&&c.gid==1000);
 recvbyte(fd,tag);recveof(fd);checked_close(fd);
}
static void assert_name(const char *name,const struct sx *want){
 struct sx got=socket_name(name);need(id_eq(&got,want));
}
static void nnp(void){
 struct ruleset r={65536,0,1};
 need(S5(PRCTL,PR_SET_NNP,1,0,0,0)==0&&S5(PRCTL,PR_GET_NNP,0,0,0,0)==1);
 int fd=fd_ok(S3(LL_CREATE,P(&r),24,0));need(S2(LL_RESTRICT,fd,0)==0);checked_close(fd);
}
__attribute__((noreturn,noinline,noclone,used)) static void descendant(int in_p,int in_a,const struct sx *op,const struct sx *ip){
 stage=15;checked_close(in_p);checked_close(in_a);check_sigpipe();need(S5(PRCTL,PR_GET_NNP,0,0,0,0)==1);dir_check();
 assert_name("inner.sock",ip);assert_name("outer.sock",op);
 stage=16;connect_byte(&inner_path,inner_plen,'p');connect_byte(&inner_abs,inner_alen,'a');
 stage=17;deny(&outer_path,outer_plen,-13);deny(&outer_abs,outer_alen,-1);
 stage=18;assert_name("inner.sock",ip);assert_name("outer.sock",op);dir_check();
 checked_close(rd);checked_close(dfd);checked_close(tmpfd);terminate(0);
}
__attribute__((noreturn,noinline,noclone,used)) static void sandbox_child(int out_p,int out_a,int from_parent[2],int to_parent[2],const struct sx *op){
 stage=6;checked_close(out_p);checked_close(out_a);checked_close(from_parent[1]);checked_close(to_parent[0]);check_sigpipe();
 dir_check();assert_name("outer.sock",op);
 stage=7;connect_byte(&outer_path,outer_plen,'P');connect_byte(&outer_abs,outer_alen,'A');sendbyte(to_parent[1],'B');recvbyte(from_parent[0],'b');
 stage=8;nnp();
 stage=9;assert_name("outer.sock",op);deny(&outer_path,outer_plen,-13);deny(&outer_abs,outer_alen,-1);sendbyte(to_parent[1],'D');
 stage=10;int in_p=listener(&inner_path,inner_plen),in_a=listener(&inner_abs,inner_alen);
 struct sx ip=socket_name("inner.sock");need(!id_eq(&ip,op));sendbyte(to_parent[1],'I');recvbyte(from_parent[0],'i');recveof(from_parent[0]);checked_close(from_parent[0]);checked_close(to_parent[1]);
 stage=11;dir_check();assert_name("inner.sock",&ip);assert_name("outer.sock",op);
 i64 pid=S0(FORK);need(pid>=0);
 if(pid==0)descendant(in_p,in_a,op,&ip);
 live_pid=pid;
 stage=12;accept_byte(in_p,pid,'p');accept_byte(in_a,pid,'a');waitok();empty_queue(in_p);empty_queue(in_a);
 stage=13;assert_name("inner.sock",&ip);assert_name("outer.sock",op);sockname(in_p,&inner_path,inner_plen);sockname(in_a,&inner_abs,inner_alen);dir_check();
 checked_close(in_p);checked_close(in_a);checked_close(rd);checked_close(dfd);checked_close(tmpfd);terminate(0);
}
__attribute__((used,noreturn)) void fixture_entry(i64 argc){
 stage=1;runtime_gate();need(argc==1&&S0(GETUID)==1000&&S0(GETEUID)==1000&&S0(GETGID)==1000&&S0(GETEGID)==1000);need(S3(CLOSE_RANGE,3,0xffffffffu,0)==0);
 i64 now=ms();need(now>=0);deadline=now+15000;block_sigpipe();bound();
 i64 parent_nnp=S5(PRCTL,PR_GET_NNP,0,0,0,0);need(parent_nnp==0||parent_nnp==1);
 i64 oldmask=S1(UMASK,077);need(oldmask>=0&&oldmask<=0777);u8 nonce[16];bound();need(S3(GETRANDOM,P(nonce),16,GRND_NONBLOCK_)==16);bound();
 static const char hex[]="0123456789abcdef";for(unsigned i=0;i<16;i++){nonce_hex[2*i]=hex[nonce[i]>>4];nonce_hex[2*i+1]=hex[nonce[i]&15];}
 nonce_hex[32]=0;u64 dn=0;add(dir_name,&dn,"hubll-",sizeof(dir_name));add(dir_name,&dn,nonce_hex,sizeof(dir_name));
 stage=2;tmpfd=fd_ok(S4(OPENAT,AT_FDCWD_,P("/tmp"),PATH|DIR|NOFOLLOW|CLOEXEC,0));tmp_id=byfd(tmpfd);struct sx named=byname(AT_FDCWD_,"/tmp");
 need(id_eq(&tmp_id,&named)&&tmp_id.uid==0&&tmp_id.gid==0&&tmp_id.mode==(S_IFDIR_|01777));
 need(S3(MKDIRAT,tmpfd,P(dir_name),0700)==0);
 dfd=fd_ok(S4(OPENAT,tmpfd,P(dir_name),PATH|DIR|NOFOLLOW|CLOEXEC,0));rd=fd_ok(S4(OPENAT,tmpfd,P(dir_name),DIR|NOFOLLOW|CLOEXEC,0));
 dir_id=byfd(dfd);need(dir_id.uid==1000&&dir_id.gid==1000&&dir_id.mode==(S_IFDIR_|0700)&&same_mount(&dir_id,&tmp_id)&&S1(FCHDIR,dfd)==0);
 dir_check();roster(0,0,0);
 pathaddr(&outer_path,&outer_plen,"outer.sock");pathaddr(&inner_path,&inner_plen,"inner.sock");absaddr(&outer_abs,&outer_alen,"/outer");absaddr(&inner_abs,&inner_alen,"/inner");
 stage=3;int out_p=listener(&outer_path,outer_plen),out_a=listener(&outer_abs,outer_alen);struct sx op=socket_name("outer.sock");
 int from_parent[2],to_parent[2];makepipe(from_parent);makepipe(to_parent);
 stage=4;i64 pid=S0(FORK);need(pid>=0);
 if(pid==0)sandbox_child(out_p,out_a,from_parent,to_parent,&op);
 live_pid=pid;checked_close(from_parent[0]);checked_close(to_parent[1]);
 stage=5;accept_byte(out_p,pid,'P');accept_byte(out_a,pid,'A');recvbyte(to_parent[0],'B');empty_queue(out_p);empty_queue(out_a);sendbyte(from_parent[1],'b');
 stage=19;recvbyte(to_parent[0],'D');recvbyte(to_parent[0],'I');struct sx ip=socket_name("inner.sock");need(!id_eq(&ip,&op));assert_name("outer.sock",&op);dir_check();
 sendbyte(from_parent[1],'i');checked_close(from_parent[1]);recveof(to_parent[0]);checked_close(to_parent[0]);
 stage=20;waitok();empty_queue(out_p);empty_queue(out_a);sockname(out_p,&outer_path,outer_plen);sockname(out_a,&outer_abs,outer_alen);assert_name("outer.sock",&op);assert_name("inner.sock",&ip);dir_check();
 stage=21;roster(1,&op,&ip);checked_close(out_p);checked_close(out_a);
 /* Only exact two owned synthetic path entries. Keep empty directory as evidence. */
 stage=22;assert_name("outer.sock",&op);need(S3(UNLINKAT,dfd,P("outer.sock"),0)==0);assert_name("inner.sock",&ip);need(S3(UNLINKAT,dfd,P("inner.sock"),0)==0);
 struct sx gone;zero(&gone,sizeof(gone));need(S5(STATX,dfd,P("outer.sock"),AT_NOFOLLOW,STATX_WANT,P(&gone))==-2&&S5(STATX,dfd,P("inner.sock"),AT_NOFOLLOW,STATX_WANT,P(&gone))==-2);dir_check();
 stage=23;checked_close(rd);checked_close(dfd);checked_close(tmpfd);need(S5(PRCTL,PR_GET_NNP,0,0,0,0)==parent_nnp&&live_pid==0);check_sigpipe();bound();
 u8 result=0xa5;need(S3(WRITE,1,P(&result),1)==1);terminate(0);
}
__asm__(".text\n.globl _start\n.type _start,@function\n_start:\n movq (%rsp),%rdi\n andq $-16,%rsp\n call fixture_entry\n ud2\n.size _start,.-_start\n.section .note.GNU-stack,\"\",@progbits\n.previous\n");
