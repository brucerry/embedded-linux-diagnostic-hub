/* Fixed one-pcluster MicroLZMA helper; source/compile-only dormant. */
#include "xz_config.h"
#define INPUT_BYTES 1048576UL
#define OUTPUT_BYTES 3803093UL
#define SLICE_SKIP 3197833UL
#define SLICE_BYTES 16544UL
#define DICT_MIN 4096U
#define DICT_MAX 8388608U
#define ARENA_BYTES 32768UL
#ifndef HUB_MLZ_RUNTIME
#define HUB_MLZ_RUNTIME 0
#endif
#if HUB_MLZ_RUNTIME != 0 && HUB_MLZ_RUNTIME != 1
#error invalid runtime admission
#endif
static const volatile uint32_t runtime_admitted=HUB_MLZ_RUNTIME;
static uint8_t input[INPUT_BYTES] __attribute__((aligned(64)));
static uint8_t output[OUTPUT_BYTES] __attribute__((aligned(64)));
static bool allocated=false;
static bool allocation_fault=false;
_Static_assert(sizeof(void *)==8 && sizeof(size_t)==8 && sizeof(uint32_t)==4,"x64 ABI");
_Static_assert(SLICE_SKIP+SLICE_BYTES<=OUTPUT_BYTES,"slice bound");
void *memcpy(void *dst,const void *src,size_t n)
{
    uint8_t *d=dst;const uint8_t *s=src;
    for(size_t i=0;i<n;++i) d[i]=s[i];
    return dst;
}
void *memmove(void *dst,const void *src,size_t n)
{
    uint8_t *d=dst;const uint8_t *s=src;
    if((uintptr_t)d<=(uintptr_t)s) {
        for(size_t i=0;i<n;++i) d[i]=s[i];
    } else {
        while(n) { --n;d[n]=s[n]; }
    }
    return dst;
}
static void hub_memzero(void *p,size_t n)
{
    volatile unsigned char *d=p;
    for(size_t i=0;i<n;++i) d[i]=0;
}
static void *hub_forbidden_alloc(size_t n)
{
    (void)n;allocation_fault=true;return NULL;
}
static void hub_forbidden_free(void *p)
{
    (void)p;allocation_fault=true;
}
#include "xz_dec_lzma2.c"
union hub_decoder_arena {
    struct xz_dec_microlzma microlzma;
    struct xz_dec_lzma2 lzma2;
    unsigned char representation[ARENA_BYTES];
} __attribute__((aligned(64)));
static union hub_decoder_arena arena;
_Static_assert(sizeof(struct xz_dec_microlzma)<=ARENA_BYTES,"fixed MicroLZMA arena");
_Static_assert(sizeof(struct xz_dec_lzma2)<=ARENA_BYTES,"fixed LZMA2 type bound");
_Static_assert(sizeof(union hub_decoder_arena)==ARENA_BYTES,"exact arena size");
_Static_assert(_Alignof(union hub_decoder_arena)>=64 &&
               _Alignof(union hub_decoder_arena)>=_Alignof(struct xz_dec_microlzma) &&
               _Alignof(union hub_decoder_arena)>=_Alignof(struct xz_dec_lzma2),"actual typed arena alignment");
static struct xz_dec_microlzma *hub_alloc_microlzma(size_t n)
{
    if(allocated || allocation_fault || n!=sizeof(arena.microlzma)) {
        allocation_fault=true;return NULL;
    }
    allocated=true;hub_memzero((unsigned char *)&arena,sizeof(arena));
    return &arena.microlzma;
}
static struct xz_dec_lzma2 *hub_alloc_lzma2(size_t n)
{
    (void)n;allocation_fault=true;return NULL;
}
static void hub_free(void *p)
{
    if(!allocated || p!=&arena.microlzma) { allocation_fault=true;return; }
    hub_memzero((unsigned char *)&arena,sizeof(arena));allocated=false;
}
static long call3(long n,long a,long b,long c)
{
    long ret;
    __asm__ volatile("syscall":"=a"(ret):"a"(n),"D"(a),"S"(b),"d"(c):"rcx","r11","memory");
    return ret;
}
static bool read_exact(uint8_t *p,size_t n)
{
    size_t pos=0;
    while(pos<n) {
        long rc=call3(0,0,(long)(uintptr_t)(p+pos),(long)(n-pos));
        if(rc<=0 || (size_t)rc>n-pos) return false;
        pos+=(size_t)rc;
    }
    return true;
}
static bool write_exact(const uint8_t *p,size_t n)
{
    size_t pos=0;
    while(pos<n) {
        long rc=call3(1,1,(long)(uintptr_t)(p+pos),(long)(n-pos));
        if(rc<=0 || (size_t)rc>n-pos) return false;
        pos+=(size_t)rc;
    }
    return true;
}
static uint32_t le32(const uint8_t p[4])
{
    return (uint32_t)p[0] | ((uint32_t)p[1]<<8) | ((uint32_t)p[2]<<16) | ((uint32_t)p[3]<<24);
}
__attribute__((noinline,used)) static int hub_main(void)
{
    if(runtime_admitted!=1U) return 90;
    uint8_t hdr[8];
    if(!read_exact(hdr,sizeof(hdr))) return 1;
    if(hdr[0]!='H'||hdr[1]!='M'||hdr[2]!='L'||hdr[3]!='1') return 2;
    uint32_t dict=le32(hdr+4);
    if(dict<DICT_MIN || dict>DICT_MAX) return 3;
    if(!read_exact(input,INPUT_BYTES)) return 4;
    uint8_t sentinel=0;
    if(call3(0,0,(long)(uintptr_t)&sentinel,1)!=0) return 5;
    size_t pad=0;
    while(pad<4096UL && input[pad]==0) ++pad;
    if(pad==4096UL || INPUT_BYTES-pad<5UL) return 6;
    uint32_t props=(uint32_t)(input[pad]^255U);
    if(props>=225U) return 7;
    uint32_t lc=props%9U,lp=(props/9U)%5U,pb=props/45U;
    if(lc+lp>4U || pb>4U) return 7;
    uint32_t comp=(uint32_t)(INPUT_BYTES-pad);
    struct xz_dec_microlzma *decoder=xz_dec_microlzma_alloc(XZ_SINGLE,dict);
    if(!decoder || !allocated || allocation_fault) return 8;
    xz_dec_microlzma_reset(decoder,comp,(uint32_t)OUTPUT_BYTES,1);
    struct xz_buf b={.in=input+pad,.in_pos=0,.in_size=comp,
                    .out=output,.out_pos=0,.out_size=OUTPUT_BYTES};
    enum xz_ret rc=xz_dec_microlzma_run(decoder,&b);
    bool ok=(rc==XZ_STREAM_END && b.in==input+pad && b.in_size==comp && b.in_pos==comp
        && b.out==output && b.out_size==OUTPUT_BYTES && b.out_pos==OUTPUT_BYTES);
    xz_dec_microlzma_end(decoder);
    if(!ok || allocated || allocation_fault) {
        hub_memzero(output,OUTPUT_BYTES);hub_memzero(input,INPUT_BYTES);return 9;
    }
    hub_memzero(input,INPUT_BYTES);
    if(!write_exact(output+SLICE_SKIP,SLICE_BYTES)) {hub_memzero(output,OUTPUT_BYTES);return 10;}
    hub_memzero(output,OUTPUT_BYTES);
    return 0;
}
__attribute__((naked,noreturn,used)) void _start(void)
{
    __asm__ volatile("andq $-16,%rsp\n\tcall hub_main\n\tmovl %eax,%edi\n\tmovl $60,%eax\n\tsyscall\n\tud2");
}
