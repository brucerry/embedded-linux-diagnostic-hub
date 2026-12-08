#define _POSIX_C_SOURCE 200809L
#include <dirent.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static void require(int ok, const char *reason) {
    if (!ok) { fprintf(stderr, "NATIVE_CONTAINER_PREFLIGHT_HOLD %s\n", reason); exit(30); }
}
static int directory(const char *path, uid_t uid, mode_t mode) {
    struct stat s;
    return lstat(path, &s)==0 && S_ISDIR(s.st_mode) && s.st_uid==uid &&
           (s.st_mode & 07777)==mode;
}
static void one_process(void) {
    DIR *proc=opendir("/proc"); require(proc!=NULL,"open-proc");
    struct dirent *entry; int count=0;
    while ((entry=readdir(proc))!=NULL) {
        if (entry->d_name[0]<'0' || entry->d_name[0]>'9' ||
            entry->d_name[strspn(entry->d_name,"0123456789")]!='\0') continue;
        require(strcmp(entry->d_name,"1")==0,"foreign-pid");
        count++;
    }
    require(closedir(proc)==0 && count==1,"pid-count");
}
int main(void) {
    require(getuid()==1000 && geteuid()==1000 && getgid()==1000 && getegid()==1000,"nonstandard-uid");
    require(getpid()==1,"not-private-pid-one");
    struct stat p;
    require(lstat("/proc",&p)==0 && S_ISDIR(p.st_mode) &&
        p.st_uid==0 && !(p.st_mode & 07022),"proc-ancestor");
    require(lstat("/proc/1",&p)==0 && S_ISDIR(p.st_mode) &&
        p.st_uid==1000 && !(p.st_mode & 07022),"self-ancestor");
    char path[128], line[256];
    ssize_t n=readlink("/proc/1/exe",path,sizeof(path)-1);
    require(n>0 && n<(ssize_t)sizeof(path)-1,"self-exe-unreadable");
    path[n]='\0'; require(strcmp(path,"/probe")==0,"self-exe-mismatch");
    FILE *status=fopen("/proc/self/status","r"); require(status!=NULL,"status");
    int caps=0, nnp=0;
    while (fgets(line,sizeof(line),status)!=NULL) {
        unsigned long long c; unsigned i;
        if (sscanf(line,"CapEff: %llx",&c)==1) caps=c==0;
        if (sscanf(line,"NoNewPrivs: %u",&i)==1) nnp=i==1;
    }
    require(!ferror(status) && fclose(status)==0 && caps && nnp,"privilege-preflight");
    one_process();
    FILE *net=fopen("/proc/net/dev","r"); require(net!=NULL,"net-dev");
    for (int i=0;i<2;i++) require(fgets(line,sizeof(line),net)!=NULL,"net-header");
    int links=0;
    while (fgets(line,sizeof(line),net)!=NULL) {
        char name[32];
        require(sscanf(line," %31[^:]:",name)==1 && strcmp(name,"lo")==0,"network-interface");
        links++;
    }
    require(!ferror(net) && fclose(net)==0 && links==1,"lo-only");
    require(directory("/home/tester",1000,0700),"owned-home");
    int scratch=open("/home/tester/receipt",O_CREAT|O_EXCL|O_RDWR|O_NOFOLLOW,0600);
    char value[4]={0};
    require(scratch>=0 && write(scratch,"OK",2)==2 && fsync(scratch)==0 &&
        pread(scratch,value,2,0)==2 && strcmp(value,"OK")==0 && close(scratch)==0 &&
        unlink("/home/tester/receipt")==0,"owned-scratch");
    one_process();
    puts("NATIVE_CONTAINER_PREFLIGHT_OK UID1000 PROC_UID0 PID1 LO_ONLY NO_INSTALLER");
    return 0;
}
