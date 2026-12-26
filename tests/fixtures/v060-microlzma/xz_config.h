#ifndef HUB_XZ_CONFIG_H
#define HUB_XZ_CONFIG_H
#define bool _Bool
#define true 1
#define false 0
#define XZ_DEC_SINGLE 1
#define XZ_DEC_MICROLZMA 1
#define XZ_INTERNAL_CRC32 0
#include "xz.h"
#define __always_inline inline __attribute__((always_inline))
#define fallthrough __attribute__((fallthrough))
#define min_t(type,a,b) ({ type hub_a=(a); type hub_b=(b); hub_a<hub_b?hub_a:hub_b; })
#define min(a,b) min_t(size_t,(a),(b))
struct xz_dec_lzma2;
static struct xz_dec_microlzma *hub_alloc_microlzma(size_t n);
static struct xz_dec_lzma2 *hub_alloc_lzma2(size_t n);
static void hub_free(void *p);
static void *hub_forbidden_alloc(size_t n);
static void hub_forbidden_free(void *p);
static void hub_memzero(void *p,size_t n);
void *memcpy(void *dst,const void *src,size_t n);
void *memmove(void *dst,const void *src,size_t n);
#define kmalloc_obj(obj) _Generic(&(obj), struct xz_dec_microlzma *: hub_alloc_microlzma, struct xz_dec_lzma2 *: hub_alloc_lzma2)(sizeof(obj))
#define kfree(p) hub_free(p)
#define vmalloc(n) hub_forbidden_alloc(n)
#define vfree(p) hub_forbidden_free(p)
#define memzero(p,n) hub_memzero((p),(n))
#endif
