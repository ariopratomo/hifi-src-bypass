#include "dsp.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#define PI 3.14159265358979323846
static HifiDSP d;
static double sine(unsigned rate,double f,double base,int ch){
 double sum=0;
 for(unsigned i=0;i<rate;i++){double l=base*sin(2*PI*f*i/rate),r=l;hifi_process(&d,&l,&r);if(i>=rate/2){double x=ch==0?l:r;sum+=x*x;}}
 return sqrt(sum/(rate/2))*sqrt(2)/base;
}
int main(void){
 assert(hifi_init(&d,48000));
 assert(!hifi_eq(&d,3,HIFI_PK,25000,3,1));
 assert(hifi_eq(&d,1,HIFI_PK,1000,6,1));
 assert(fabs(20*log10(sine(48000,1000,.05,0))-6)<.15);
 assert(hifi_init(&d,48000));assert(hifi_eq(&d,1,HIFI_PK,1000,6,1));
 assert(fabs(20*log10(sine(48000,1000,.05,1)))<.05);
 assert(hifi_init(&d,48000));assert(hifi_eq(&d,3,HIFI_NO,1000,0,5));
 assert(sine(48000,1000,.1,0)<.01);
 assert(hifi_init(&d,48000));d.width=0;double l=1,r=0;hifi_process(&d,&l,&r);assert(l==.5&&r==.5);
 assert(hifi_init(&d,48000));d.crossfeed=.3;l=1;r=0;hifi_process(&d,&l,&r);assert(l>0&&l<1&&r>0);
 assert(hifi_init(&d,48000));double ir[3]={.5,.25,.25};assert(hifi_ir(&d,ir,NULL,3,1));
 l=1;r=1;hifi_process(&d,&l,&r);assert(fabs(l-.5)<1e-9);l=r=0;hifi_process(&d,&l,&r);assert(fabs(l-.25)<1e-9);l=r=0;hifi_process(&d,&l,&r);assert(fabs(l-.25)<1e-9);
 assert(hifi_init(&d,48000));assert(hifi_dynamic(&d,6500,2,-24,4,8,3,80));double db=20*log10(sine(48000,6500,.5,0));assert(db<-3&&db>-8.5);
 assert(hifi_init(&d,48000));assert(hifi_dynamic(&d,6500,2,-24,4,8,3,80));assert(fabs(20*log10(sine(48000,6500,.005,0)))<.15);
 puts("DSP Lab PASS: exact PEQ response, independent channels, notch, width, crossfeed, FIR impulse, linked dynamic EQ/de-esser.");
}
