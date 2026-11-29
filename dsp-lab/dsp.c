#include "dsp.h"
#include <math.h>
#include <string.h>
#define PI 3.14159265358979323846264338327950288
static int range(double v,double a,double b){return isfinite(v)&&v>=a&&v<=b;}
int hifi_biquad(HifiBiquad *f,HifiType t,double fc,double gain,double q,unsigned rate){
  if(!f||!range(fc,20,rate*.49)||!range(gain,-24,24)||!range(q,.1,20)||rate<8000||rate>384000)return 0;
  double a=pow(10,gain/40),w=2*PI*fc/rate,c=cos(w),s=sin(w),alpha=s/(2*q),k=2*sqrt(a)*alpha;
  double b0,b1,b2,a0,a1,a2;
  switch(t){
    case HIFI_PK:b0=1+alpha*a;b1=-2*c;b2=1-alpha*a;a0=1+alpha/a;a1=-2*c;a2=1-alpha/a;break;
    case HIFI_LS:b0=a*((a+1)-(a-1)*c+k);b1=2*a*((a-1)-(a+1)*c);b2=a*((a+1)-(a-1)*c-k);a0=(a+1)+(a-1)*c+k;a1=-2*((a-1)+(a+1)*c);a2=(a+1)+(a-1)*c-k;break;
    case HIFI_HS:b0=a*((a+1)+(a-1)*c+k);b1=-2*a*((a-1)+(a+1)*c);b2=a*((a+1)+(a-1)*c-k);a0=(a+1)-(a-1)*c+k;a1=2*((a-1)-(a+1)*c);a2=(a+1)-(a-1)*c-k;break;
    case HIFI_NO:b0=1;b1=-2*c;b2=1;a0=1+alpha;a1=-2*c;a2=1-alpha;break;
    case HIFI_HP:b0=(1+c)/2;b1=-(1+c);b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;break;
    case HIFI_LP:b0=(1-c)/2;b1=1-c;b2=b0;a0=1+alpha;a1=-2*c;a2=1-alpha;break;
    case HIFI_BP:b0=alpha;b1=0;b2=-alpha;a0=1+alpha;a1=-2*c;a2=1-alpha;break;
    default:return 0;
  }
  if(!isfinite(a0)||a0==0)return 0;
  f->b0=b0/a0;f->b1=b1/a0;f->b2=b2/a0;f->a1=a1/a0;f->a2=a2/a0;
  return 1;
}
double hifi_tick(HifiBiquad *f,double x){
  double y=f->b0*x+f->z1;f->z1=f->b1*x-f->a1*y+f->z2;f->z2=f->b2*x-f->a2*y;
  return y;
}
int hifi_init(HifiDSP *d,unsigned rate){
  if(!d||rate<8000||rate>384000)return 0;
  memset(d,0,sizeof(*d));d->rate=rate;d->preamp=1;d->width=1;d->crossalpha=1-exp(-2*PI*700/rate);return 1;
}
int hifi_eq(HifiDSP *d,unsigned mask,HifiType t,double f,double g,double q){
  if(!d||d->filters>=HIFI_MAX_FILTERS||mask<1||mask>3)return 0;
  HifiFilter *x=&d->filter[d->filters];memset(x,0,sizeof(*x));x->mask=mask;
  if(!hifi_biquad(&x->ch[0],t,f,g,q,d->rate)||!hifi_biquad(&x->ch[1],t,f,g,q,d->rate))return 0;
  d->filters++;return 1;
}
int hifi_dynamic(HifiDSP *d,double f,double q,double th,double ratio,double cut,double attack,double release){
  if(!d||d->dynamics>=HIFI_MAX_DYNAMIC||!range(th,-60,-3)||!range(ratio,1,10)||!range(cut,0,12)||!range(attack,1,100)||!range(release,20,1000))return 0;
  HifiDynamic *x=&d->dyn[d->dynamics];memset(x,0,sizeof(*x));x->freq=f;x->q=q;x->threshold=th;x->ratio=ratio;x->maxcut=cut;x->attack=exp(-1/(attack*.001*d->rate));x->release=exp(-1/(release*.001*d->rate));
  for(unsigned c=0;c<2;c++)if(!hifi_biquad(&x->detector[c],HIFI_BP,f,0,q,d->rate)||!hifi_biquad(&x->audio[c],HIFI_PK,f,0,q,d->rate))return 0;
  d->dynamics++;return 1;
}
int hifi_ir(HifiDSP *d,const double *left,const double *right,unsigned n,int normalize){
  if(!d||!left||n<1||n>HIFI_MAX_IR)return 0;
  double sum[2]={0,0};for(unsigned i=0;i<n;i++){
    double r=right?right[i]:left[i];
    if(!range(left[i],-1,1)||!range(r,-1,1))return 0;
    sum[0]+=fabs(left[i]);sum[1]+=fabs(r);
  }
  double scale=normalize?fmax(1,fmax(sum[0],sum[1])):1;
  for(unsigned i=0;i<n;i++){d->ir[0][i]=left[i]/scale;d->ir[1][i]=(right?right[i]:left[i])/scale;}
  d->taps=n;d->pos=0;memset(d->delay,0,sizeof(d->delay));return 1;
}
void hifi_process(HifiDSP *d,double *l,double *r){
  double x[2]={*l*d->preamp,*r*d->preamp};
  for(unsigned i=0;i<d->filters;i++)for(unsigned c=0;c<2;c++)if(d->filter[i].mask&(1u<<c))x[c]=hifi_tick(&d->filter[i].ch[c],x[c]);
  for(unsigned i=0;i<d->dynamics;i++){
    HifiDynamic *v=&d->dyn[i];
    double det=fmax(fabs(hifi_tick(&v->detector[0],x[0])),fabs(hifi_tick(&v->detector[1],x[1])));
    double a=det>v->env?v->attack:v->release;v->env=a*v->env+(1-a)*det;
    if((v->n++&31u)==0){
      double db=20*log10(fmax(v->env,1e-12));
      v->gain=-fmin(v->maxcut,fmax(0,db-v->threshold)*(1-1/v->ratio));
      for(unsigned c=0;c<2;c++)hifi_biquad(&v->audio[c],HIFI_PK,v->freq,v->gain,v->q,d->rate);
    }
    for(unsigned c=0;c<2;c++)x[c]=hifi_tick(&v->audio[c],x[c]);
  }
  double mid=(x[0]+x[1])*.5,side=(x[0]-x[1])*.5*d->width;x[0]=mid+side;x[1]=mid-side;
  if(d->crossfeed>0){
    for(unsigned c=0;c<2;c++)d->crossstate[c]+=d->crossalpha*(x[c]-d->crossstate[c]);
    double a=x[0],b=x[1];x[0]=(a+d->crossfeed*d->crossstate[1])/(1+d->crossfeed);x[1]=(b+d->crossfeed*d->crossstate[0])/(1+d->crossfeed);
  }
  if(d->taps){
    for(unsigned c=0;c<2;c++){
      d->delay[c][d->pos]=x[c];double sum=0;unsigned p=d->pos;
      for(unsigned k=0;k<d->taps;k++){sum+=d->ir[c][k]*d->delay[c][p];p=p?p-1:d->taps-1;}
      x[c]=sum;
    }
    d->pos=(d->pos+1)%d->taps;
  }
  *l=x[0];*r=x[1];
}
