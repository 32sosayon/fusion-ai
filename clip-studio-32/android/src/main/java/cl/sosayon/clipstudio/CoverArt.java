package cl.sosayon.clipstudio;

import android.graphics.*;
import android.text.TextPaint;
import android.text.StaticLayout;
import android.text.Layout;
import java.util.Locale;

final class CoverArt {
    private static final int BG=0xff111322, WHITE=0xfff3f5ff;
    final int accent, tint; final boolean alternate;
    final Bitmap photo; final String title;
    final Paint painter=new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG);
    final TextPaint text=new TextPaint(Paint.ANTI_ALIAS_FLAG);
    final RectF img=new RectF();
    StaticLayout layout; int layoutWidth=-1,layoutMode=-1;
    CoverArt(Bitmap portrait,String title,int palette,boolean alternate){
        photo=portrait;this.title=title.isEmpty()?"32sosayon":title;
        accent=new int[]{0xffadf5d5,0xffffd19c,0xffdcb8ff,0xffdfe8f7}[palette];
        tint=new int[]{0xff17324a,0xff542811,0xff41155a,0xff30343a}[palette];
        this.alternate=alternate;
    }
    void color(int c){painter.setColor(c);painter.setShader(null);painter.setStyle(Paint.Style.FILL);}
    void background(Canvas c,float w,float h,float phase,float a){
        c.drawColor(BG);
        float z=Math.max(w/photo.getWidth(),h/photo.getHeight())*(1.025f+0.075f*a+0.025f*phase);
        float ww=photo.getWidth()*z,hh=photo.getHeight()*z;
        float x=(w-ww)/2,y=(h-hh)/2;
        img.set(x,y,x+ww,y+hh);
        color(WHITE);c.drawBitmap(photo,null,img,painter);
        color(Color.BLACK);
        painter.setShader(new LinearGradient(0,0,0,h,new int[]{0xcc08091c,0x3308091c,0x0008091c,0x8808091c,0xff0a0c1f},
                new float[]{0f,.15f,.45f,.65f,1f},Shader.TileMode.CLAMP));
        c.drawRect(0,0,w,h,painter);
        color(tint);painter.setAlpha(57);c.drawRect(0,0,w,h,painter);painter.setAlpha(255);
    }
    void draw(Bitmap dest,float progression,float level,float[] waveform,int frame,boolean clip){
        Canvas c=new Canvas(dest);float w=dest.getWidth(),h=dest.getHeight();
        background(c,w,h,progression,level);
        float m=w*.072f,x0=m,x1=w-m;
        color(0xffa7f7cd);painter.setAlpha(171);
        c.drawRect(x0,h*.050f,x0+w*.062f,h*.0515f,painter);
        c.drawRect(x0,h*.050f,x0+w*.002f,h*.077f,painter);painter.setAlpha(255);
        label(c,"32SOSAYON   /   "+(clip?"VIDEOCLIP":"ESTUDIO"),x0,h*.101f,w*.031f,accent,1);
        if(clip){label(c,String.format(Locale.ROOT,"%02d:%02d",frame/24/60,frame/24%60),x1,h*.101f,w*.030f,WHITE,2);}
        if(alternate&&!clip){
            alternative(c,w,h,x0,x1);return;
        }
        int mode=clip?1:0;
        if(layoutWidth!=(int)w||layoutMode!=mode){
            text.setColor(WHITE);text.setTypeface(Typeface.create("sans-serif-condensed",Typeface.BOLD));
            text.setTextSize(w*(title.length()>32?.079f:.102f));
            String txt=title.toUpperCase(Locale.forLanguageTag("es-CL"));
            layout=StaticLayout.Builder.obtain(txt,0,txt.length(),text,(int)(w-2*m)).setIncludePad(false).setMaxLines(3)
                .setEllipsize(android.text.TextUtils.TruncateAt.END).setLineSpacing(0,1.03f).build();
            layoutWidth=(int)w;layoutMode=mode;
        }
        c.save();c.translate(x0,h*(clip?.805f:.891f)-layout.getHeight());layout.draw(c);c.restore();
        if(clip&&waveform!=null){
            float barsY=h*.879f;
            for(int i=0;i<38;i++){
                int v=Math.max(0,Math.min(waveform.length-1,frame+i-18));
                float e=Math.min(1,.05f+3.4f*waveform[v]);
                float xp=x0+(x1-x0)*i/38f, hp=h*.045f*e;
                color(i>=16&&i<=20?accent:0xff8fadc6);painter.setAlpha(i>=16&&i<=20?255:170);
                c.drawRoundRect(xp,barsY-hp,xp+w*.011f,barsY+hp,w*.004f,w*.004f,painter);
            }
            painter.setAlpha(255);
            color(0xff63748c);c.drawRect(x0,h*.944f,x1,h*.946f,painter);
            color(accent);c.drawRect(x0,h*.944f,x0+(x1-x0)*progression,h*.946f,painter);
        }else{
            color(accent);c.drawRect(x0,h*.918f,x0+w*.23f,h*.922f,painter);
            label(c,"32SOSAYON   ·   VISUAL ORIGINAL",x0,h*.951f,w*.026f,0xffb6bbd4,1);
        }
    }
    private void alternative(Canvas c,float w,float h,float x0,float x1){
        float p=w*.079f, top=h*.236f, bottom=h*.702f, boxW=x1-x0;
        color(BG);painter.setAlpha(238);c.drawRect(0,h*.122f,w,h,painter);
        color(accent);c.drawRect(x0,top-w*.010f,x1,bottom+w*.010f,painter);
        float x=x0+w*.01f,width=boxW-w*.02f, y=top,height=bottom-top;
        float z=Math.max(width/photo.getWidth(),height/photo.getHeight());
        float ww=photo.getWidth()*z,hh=photo.getHeight()*z;
        c.save();c.clipRect(x,y,x+width,y+height);
        color(WHITE);img.set(x+(width-ww)*.5f,y+(height-hh)*.47f,x+(width+ww)*.5f,y+(height+hh)*.47f);
        c.drawBitmap(photo,null,img,painter);c.restore();
        text.setColor(WHITE);text.setTypeface(Typeface.create("sans-serif",Typeface.BOLD));text.setTextSize(w*.072f);
        String label=title.toUpperCase(Locale.forLanguageTag("es-CL"));
        StaticLayout lay=StaticLayout.Builder.obtain(label,0,label.length(),text,(int)boxW).setIncludePad(false)
            .setMaxLines(2).setEllipsize(android.text.TextUtils.TruncateAt.END).build();
        c.save();c.translate(x0,h*.147f);lay.draw(c);c.restore();
        color(accent);c.drawRect(x0,bottom+h*.035f,x1,bottom+h*.037f,painter);
        label(c,"32SOSAYON",x0,h*.825f,w*.080f,accent,1);
        label(c,"CORTE VISUAL   /   EDICIÓN B",x0,h*.883f,w*.030f,WHITE,1);
    }
    private void label(Canvas c,String s,float x,float y,float sz,int col,int align){
        color(col);painter.setTextSize(sz);painter.setTypeface(Typeface.create("monospace",Typeface.BOLD));
        painter.setTextAlign(align==2?Paint.Align.RIGHT:Paint.Align.LEFT);
        c.drawText(s,x,y,painter);
    }
}
