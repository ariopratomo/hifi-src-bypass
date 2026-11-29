/* Offline WAV reference only. PCM16 mono/stereo inputs and same-rate IR.
   No audio device capture or Android system effect integration. */
#include "dsp.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>
#include <errno.h>
static HifiDSP dsp;
typedef struct {FILE *f;unsigned rate,ch,frames;long data;} Wav;
static unsigned u16(const unsigned char *p){return p[0]|((unsigned)p[1]<<8);}
static uint32_t u32(const unsigned char *p){return p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);}
static void put16(FILE*f,unsigned v){fputc(v&255,f);fputc((v>>8)&255,f);}
static void put32(FILE*f,uint32_t v){put16(f,v&65535);put16(f,v>>16);}
static int open_wav(const char *p,Wav *w){
 memset(w,0,sizeof(*w));w->f=fopen(p,"rb");if(!w->f)return 0;
 unsigned char h[16];uint32_t size=0;int fmt=0,data=0;
 if(fread(h,1,12,w->f)!=12||memcmp(h,"RIFF",4)||memcmp(h+8,"WAVE",4))goto bad;
 if(fseek(w->f,0,SEEK_END))goto bad;
 long end=ftell(w->f),limit=(long)u32(h+4)+8;
 if(end<12||limit<12||limit>end||fseek(w->f,12,SEEK_SET))goto bad;
 while(ftell(w->f)<=limit-8&&fread(h,1,8,w->f)==8){
   uint32_t n=u32(h+4);long start=ftell(w->f);
   if(start<0||n>(uint32_t)(limit-start)||n+(n&1u)>(uint32_t)(limit-start))goto bad;
   if(memcmp(h,"fmt ",4)==0){
     if(fmt||n<16||fread(h,1,16,w->f)!=16)goto bad;
     w->ch=u16(h+2);w->rate=u32(h+4);
     if(u16(h)!=1||(w->ch!=1&&w->ch!=2)||u16(h+14)!=16||u16(h+12)!=2*w->ch||w->rate<8000||w->rate>192000)goto bad;
     fmt=1;
   }else if(memcmp(h,"data",4)==0){if(data)goto bad;w->data=start;size=n;data=1;}
   if(fseek(w->f,start+(long)n+(n&1),SEEK_SET))goto bad;
 }
 if(!fmt||!data||size==0||size%(w->ch*2)||size/(w->ch*2)>w->rate*120u)goto bad;
 w->frames=size/(w->ch*2);if(fseek(w->f,w->data,SEEK_SET))goto bad;return 1;
 bad:fclose(w->f);w->f=NULL;return 0;
}
static int frame(Wav*w,double *l,double*r){unsigned char b[4];size_t n=w->ch*2;if(fread(b,1,n,w->f)!=n)return 0;*l=(int16_t)u16(b)/32768.;*r=w->ch==1?*l:(int16_t)u16(b+2)/32768.;return 1;}
static int number(const char *s,double lo,double hi,double *result){char *end;errno=0;double x=strtod(s,&end);if(errno||!s[0]||*end||!isfinite(x)||x<lo||x>hi)return 0;*result=x;return 1;}
static int eqtype(const char*s,HifiType *t){const char *names[]={"PK","LS","HS","NO","HP","LP","BP"};for(int i=0;i<7;i++)if(!strcmp(s,names[i])){*t=(HifiType)i;return 1;}return 0;}
static int set_ir(const char *p,unsigned rate){
 Wav w;if(!open_wav(p,&w))return 0;double l[HIFI_MAX_IR],r[HIFI_MAX_IR];int ok=w.rate==rate&&w.frames<=HIFI_MAX_IR;
 for(unsigned i=0;ok&&i<w.frames;i++)ok=frame(&w,&l[i],&r[i]);
 if(ok)ok=hifi_ir(&dsp,l,r,w.frames,1);
 fclose(w.f);return ok;
}
static void usage(void){fputs("Usage: hifi-dsp-lab input.wav output.wav [--preamp dB] [--peq both|L|R PK|LS|HS|NO|HP|LP Hz dB Q] [--dynamic Hz Q threshold ratio maxCut attackMs releaseMs] [--width 0..1.5] [--crossfeed 0..0.4] [--ir ir.wav]\nPCM16 mono/stereo, max 120 sec; stereo output, IR <=2048 taps. No overwrite. OFFLINE only.\n",stderr);}
int main(int argc,char **argv){
 if(argc<3){usage();return 2;}Wav w;if(!open_wav(argv[1],&w)){fputs("Unsupported/truncated input WAV\n",stderr);return 2;}
 if(!hifi_init(&dsp,w.rate)){fclose(w.f);return 2;}
 int ok=1;
 for(int i=3;i<argc&&ok;){const char *k=argv[i++];double a,b,c,d,e,f,g;
   if(!strcmp(k,"--preamp")&&i<argc){ok=number(argv[i++],-24,0,&a);if(ok)dsp.preamp=pow(10,a/20);}
   else if(!strcmp(k,"--width")&&i<argc)ok=number(argv[i++],0,1.5,&dsp.width);
   else if(!strcmp(k,"--crossfeed")&&i<argc)ok=number(argv[i++],0,.4,&dsp.crossfeed);
   else if(!strcmp(k,"--ir")&&i<argc)ok=set_ir(argv[i++],w.rate);
   else if(!strcmp(k,"--peq")&&i+4<argc){
      const char *scope=argv[i++];unsigned mask=!strcmp(scope,"both")?3:!strcmp(scope,"L")?1:!strcmp(scope,"R")?2:0;HifiType t;
      ok=mask&&eqtype(argv[i],&t)&&number(argv[i+1],20,w.rate*.49,&a)&&number(argv[i+2],-24,24,&b)&&number(argv[i+3],.1,20,&c)&&hifi_eq(&dsp,mask,t,a,b,c);i+=4;
   }else if(!strcmp(k,"--dynamic")&&i+6<argc){
      ok=number(argv[i],20,w.rate*.49,&a)&&number(argv[i+1],.1,20,&b)&&number(argv[i+2],-60,-3,&c)&&number(argv[i+3],1,10,&d)&&number(argv[i+4],0,12,&e)&&number(argv[i+5],1,100,&f)&&number(argv[i+6],20,1000,&g)&&hifi_dynamic(&dsp,a,b,c,d,e,f,g);i+=7;
   }else ok=0;
 }
 if(!ok){usage();fclose(w.f);return 2;}
 FILE*out=fopen(argv[2],"wbx");if(!out){perror("Output must be a new file");fclose(w.f);return 2;}
 fwrite("RIFF",1,4,out);put32(out,36+w.frames*4);fwrite("WAVEfmt ",1,8,out);put32(out,16);put16(out,1);put16(out,2);put32(out,w.rate);put32(out,w.rate*4);put16(out,4);put16(out,16);fwrite("data",1,4,out);put32(out,w.frames*4);
 unsigned clipped=0;double peak=0,energy=0;
 for(unsigned i=0;i<w.frames&&ok;i++){
   double l,r;ok=frame(&w,&l,&r);if(!ok)break;hifi_process(&dsp,&l,&r);
   if(!isfinite(l)||!isfinite(r)){ok=0;break;}
   double p=fmax(fabs(l),fabs(r));peak=fmax(peak,p);energy+=(l*l+r*r)*.5;
   if(p>=1)clipped++;
   long s0=lrint(fmax(-1,fmin(32767./32768,l))*32768),s1=lrint(fmax(-1,fmin(32767./32768,r))*32768);put16(out,(unsigned)s0);put16(out,(unsigned)s1);
 }
 if(ferror(out))ok=0;
 if(fclose(out))ok=0;
 fclose(w.f);
 if(!ok){remove(argv[2]);fputs("Processing or write failed\n",stderr);return 3;}
 printf("Processed %u frames @ %u Hz. Peak %.2f dBFS; RMS %.2f dBFS; clipped frames %u. Offline, not the Android output.\n",w.frames,w.rate,20*log10(fmax(peak,1e-12)),10*log10(fmax(energy/w.frames,1e-24)),clipped);return 0;
}
