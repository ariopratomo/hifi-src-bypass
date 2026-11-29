/* Portable offline DSP reference. No Android HAL registration. */
#ifndef HIFI_DSP_LAB_H
#define HIFI_DSP_LAB_H
#include <stddef.h>
#define HIFI_MAX_FILTERS 20
#define HIFI_MAX_DYNAMIC 4
#define HIFI_MAX_IR 2048
typedef enum {HIFI_PK,HIFI_LS,HIFI_HS,HIFI_NO,HIFI_HP,HIFI_LP,HIFI_BP} HifiType;
typedef struct {double b0,b1,b2,a1,a2,z1,z2;} HifiBiquad;
typedef struct {HifiBiquad ch[2]; unsigned mask;} HifiFilter;
typedef struct {double freq,q,threshold,ratio,maxcut,attack,release,env,gain;HifiBiquad detector[2],audio[2];unsigned n;} HifiDynamic;
typedef struct {
  unsigned rate, filters, dynamics, taps, pos;
  double preamp,width,crossfeed,crossalpha,crossstate[2],ir[2][HIFI_MAX_IR],delay[2][HIFI_MAX_IR];
  HifiFilter filter[HIFI_MAX_FILTERS];HifiDynamic dyn[HIFI_MAX_DYNAMIC];
} HifiDSP;
int hifi_biquad(HifiBiquad*,HifiType,double,double,double,unsigned);
double hifi_tick(HifiBiquad*,double);
int hifi_init(HifiDSP*,unsigned);
int hifi_eq(HifiDSP*,unsigned mask,HifiType,double,double,double);
int hifi_dynamic(HifiDSP*,double,double,double,double,double,double,double);
int hifi_ir(HifiDSP*,const double*,const double*,unsigned,int normalize);
void hifi_process(HifiDSP*,double*,double*);
#endif
