package cl.sosayon.clipstudio;

import android.content.Context;
import android.graphics.*;
import android.media.*;
import android.net.Uri;
import android.os.Build;
import java.io.*;
import java.nio.*;
import java.util.*;

final class MediaWork {
    interface Report {void progress(int p,String message);void check()throws InterruptedException;}
    static final int W=576,H=1024,FPS=24;
    static final long SECOND=1_000_000L;
    static int track(MediaExtractor x,String prefix){
        for(int i=0;i<x.getTrackCount();i++){String type=x.getTrackFormat(i).getString(MediaFormat.KEY_MIME);if(type!=null&&type.startsWith(prefix))return i;}
        return -1;
    }
    static int integer(MediaFormat f,String k,int fallback){return f.containsKey(k)?f.getInteger(k):fallback;}
    static final class Extract implements AutoCloseable{
        final MediaExtractor x=new MediaExtractor();
        Extract(Context c,Uri u)throws IOException{try{x.setDataSource(c,u,null);}catch(IOException|RuntimeException e){x.release();throw e;}}
        Extract(File p)throws IOException{try{x.setDataSource(p.getPath());}catch(IOException|RuntimeException e){x.release();throw e;}}
        public void close(){x.release();}
    }
    static final class Mux implements AutoCloseable{
        final MediaMuxer m; boolean started,finished;
        Mux(File f)throws IOException{m=new MediaMuxer(f.getPath(),MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4);}
        void start(){m.start();started=true;}
        void finish(){m.stop();finished=true;}
        public void close(){if(started&&!finished)try{m.stop();}catch(RuntimeException ignored){}m.release();}
    }
    static final class Codec implements AutoCloseable{
        final MediaCodec c; boolean started;
        Codec(String mime,boolean writer)throws IOException{c=writer?MediaCodec.createEncoderByType(mime):MediaCodec.createDecoderByType(mime);}
        void start(){c.start();started=true;}
        public void close(){try{if(started)c.stop();}catch(RuntimeException ignored){}c.release();}
    }
    static ByteBuffer sized(ByteBuffer b,long n)throws IOException{
        if(n>24L*1024*1024)throw new IOException("Una muestra del archivo excede el límite de 24 MB.");
        if(n<0)throw new IOException("La muestra de video no tiene datos.");
        if(b==null||n>b.capacity())return ByteBuffer.allocateDirect((int)Math.max(n,65536));
        b.clear();return b;
    }
    static int sampleFlags(MediaExtractor x)throws IOException{
        int f=x.getSampleFlags();
        if((f&MediaExtractor.SAMPLE_FLAG_ENCRYPTED)!=0)throw new IOException("No se pueden editar archivos protegidos.");
        if((f&MediaExtractor.SAMPLE_FLAG_PARTIAL_FRAME)!=0)throw new IOException("El archivo contiene muestras incompletas.");
        return (f&MediaExtractor.SAMPLE_FLAG_SYNC)!=0?MediaCodec.BUFFER_FLAG_KEY_FRAME:0;
    }
    static String trim(Context c,Uri source,long from,long len,File out,Report r)throws Exception{
        r.progress(8,"Buscando el fotograma de inicio…");
        try(Extract handle=new Extract(c,source);Mux outMux=new Mux(out)){
            MediaExtractor x=handle.x;
            int v=track(x,"video/"),a=track(x,"audio/");
            if(v<0)throw new IOException("El archivo no contiene video.");
            MediaFormat vf=x.getTrackFormat(v);String vm=vf.getString(MediaFormat.KEY_MIME);
            if(!"video/avc".equals(vm)&&!"video/hevc".equals(vm))throw new IOException("El recorte requiere un MP4 H.264 o HEVC.");
            if(a>=0&&!"audio/mp4a-latm".equals(x.getTrackFormat(a).getString(MediaFormat.KEY_MIME)))throw new IOException("El recorte directo exige audio AAC (o un video sin audio).");
            x.selectTrack(v);
            x.seekTo(from,MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            long base=x.getSampleTime();
            if(base<0||base>=from+len|| (vf.containsKey(MediaFormat.KEY_DURATION)&&from>=vf.getLong(MediaFormat.KEY_DURATION)))throw new IOException("El inicio está fuera del video.");
            if(a>=0){x.selectTrack(a);x.seekTo(from,MediaExtractor.SEEK_TO_PREVIOUS_SYNC);}
            int rot=integer(vf,MediaFormat.KEY_ROTATION,0);
            if(rot==0||rot==90||rot==180||rot==270)outMux.m.setOrientationHint(rot);
            int dv=outMux.m.addTrack(vf),da=a>=0?outMux.m.addTrack(x.getTrackFormat(a)):-1;
            MediaCodec.BufferInfo b=new MediaCodec.BufferInfo();outMux.start();ByteBuffer data=null;
            long end=from+len,maxWritten=0;int samples=0;boolean begun=false;
            for(;;){
                r.check();int t=x.getSampleTrackIndex();long at=x.getSampleTime();
                if(t<0||at<0||at>=end)break;
                if(at>=base&&(t==v||t==a)){
                    int flags=sampleFlags(x);
                    if(t==v&&!begun&&(flags&MediaCodec.BUFFER_FLAG_KEY_FRAME)!=0&&at==base)begun=true;
                    if(t!=v||begun){
                        data=sized(data,x.getSampleSize());int n=x.readSampleData(data,0);if(n>0){
                            b.set(0,n,at-base,flags);outMux.m.writeSampleData(t==v?dv:da,data,b);
                            if(t==v){samples++;maxWritten=Math.max(maxWritten,at-base);}
                        }
                    }
                }
                if(!x.advance())break;
                if(samples%16==0)r.progress(15+(int)(80*Math.max(0,at-base)/Math.max(1,end-base)),"Recortando video…");
            }
            if(samples<2||maxWritten<250_000)throw new IOException("No hay suficientes cuadros en el tramo elegido.");
            outMux.finish();
            return String.format(Locale.ROOT,"Recorte listo · inicio real %.2f s.",base/1e6);
        }
    }

    static Bitmap photo(Context c,Uri u,int edge)throws IOException{
        if(Build.VERSION.SDK_INT>=28){
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.getContentResolver(),u),(d,info,s)->{
                int w=info.getSize().getWidth(),h=info.getSize().getHeight();int k=Math.max(w,h);
                if(k>edge)d.setTargetSize(Math.max(1,(int)((long)w*edge/k)),Math.max(1,(int)((long)h*edge/k)));
                d.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            });
        }
        BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;
        try(InputStream in=c.getContentResolver().openInputStream(u)){if(in==null)throw new IOException("No se puede leer el retrato.");BitmapFactory.decodeStream(in,null,o);}
        if(o.outWidth<=0||o.outHeight<=0)throw new IOException("No se reconoce el retrato.");
        o.inJustDecodeBounds=false;o.inSampleSize=1;
        while(Math.max(o.outWidth,o.outHeight)/o.inSampleSize>edge*2)o.inSampleSize*=2;
        try(InputStream in=c.getContentResolver().openInputStream(u)){
            Bitmap b=BitmapFactory.decodeStream(in,null,o);if(b==null)throw new IOException("No se puede abrir el retrato.");return b;
        }
    }
    static Bitmap posterFromVideo(Context c,Uri u,long from)throws IOException{
        MediaMetadataRetriever r=new MediaMetadataRetriever();
        try{
            r.setDataSource(c,u);
            String d=r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            if(d!=null&&from>=Long.parseLong(d)*1000)throw new IOException("El inicio seleccionado está fuera del video.");
            Bitmap b=Build.VERSION.SDK_INT>=27?r.getScaledFrameAtTime(from,MediaMetadataRetriever.OPTION_CLOSEST,1080,1080):r.getFrameAtTime(from,MediaMetadataRetriever.OPTION_CLOSEST);
            // getScaledFrameAtTime conserva la proporción dentro de este cuadro máximo.
            if(b==null)throw new IOException("No se encontró un fotograma para la portada.");
            return b;
        }finally{r.release();}
    }
    static String cover(Context c,Uri v,Uri p,String title,long from,File file,Report r,int palette,boolean alt)throws Exception{
        r.progress(15,"Preparando la imagen de portada…");
        Bitmap src=p!=null?photo(c,p,1920):posterFromVideo(c,v,from);
        Bitmap out=Bitmap.createBitmap(1080,1920,Bitmap.Config.ARGB_8888);
        try{
            r.check();new CoverArt(src,title,palette,alt).draw(out,0f,0f,null,0,false);
            try(FileOutputStream o=new FileOutputStream(file)){
                if(!out.compress(Bitmap.CompressFormat.JPEG,92,o))throw new IOException("No se pudo guardar la portada.");
            }
        }finally{out.recycle();src.recycle();}
        return "Portada de 1080 × 1920 lista.";
    }
    static long suggest(Context c,Uri audio,long len,Report r)throws Exception{
        Pcm am=decode(c,audio,0,35*SECOND,r);r.check();
        return ClipLogic.suggest(am.energies(20),am.durationUs(),len);
    }
    static String visualizer(Context c,Uri audio,Uri p,String title,long from,long req,File dst,Report r,int palette)throws Exception{
        r.progress(4,"Leyendo el tramo real de tu canción…");
        Pcm pcm=decode(c,audio,from,req,r);
        if(pcm.durationUs()<1_000_000L)throw new IOException("Queda menos de un segundo de audio desde ese inicio.");
        Bitmap src=photo(c,p,1440);
        File temp=null;
        try{
            temp=File.createTempFile("studio-audio-",".mp4",c.getCacheDir());
            r.progress(14,"Preparando audio AAC…");encodeAudio(pcm,temp,r);
            r.check();VideoWriter.write(new CoverArt(src,title,palette,false),pcm,temp,dst,r);
        }finally{if(temp!=null)temp.delete();src.recycle();}
        return String.format(Locale.ROOT,"Videoclip vertical listo · %.1f s a 24 fps.",pcm.durationUs()/1e6);
    }
    static String packageClip(Context c,Uri a,Uri p,String title,long len,File file,Report r,int palette)throws Exception{
        File mp4=null,first=null,second=null;
        try{
            mp4=File.createTempFile("studio-clip-",".mp4",c.getCacheDir());
            first=File.createTempFile("studio-cover-a-",".jpg",c.getCacheDir());
            second=File.createTempFile("studio-cover-b-",".jpg",c.getCacheDir());
            r.progress(5,"Buscando el tramo más intenso…");
            long realStart=suggest(c,a,len,r);
            visualizer(c,a,p,title,realStart,len,mp4,r,palette);
            r.check();cover(c,null,p,title,0,first,r,palette,false);
            r.check();cover(c,null,p,title,0,second,r,palette,true);
            r.progress(95,"Empaquetando el video y las dos portadas…");
            try(java.util.zip.ZipOutputStream z=new java.util.zip.ZipOutputStream(new FileOutputStream(file))){
                File[] inputs={mp4,first,second};String[] names={"videoclip-vertical.mp4","portada-A-retrato.jpg","portada-B-editorial.jpg"};
                byte[] buffer=new byte[65536];
                for(int i=0;i<inputs.length;i++){
                    z.putNextEntry(new java.util.zip.ZipEntry(names[i]));
                    try(InputStream in=new FileInputStream(inputs[i])){int n;while((n=in.read(buffer))!=-1){r.check();z.write(buffer,0,n);}}
                    z.closeEntry();
                }
            }
            return String.format(Locale.ROOT,"ZIP listo: video y dos portadas · inicio sugerido %.2f s.",realStart/1e6);
        }finally{for(File f:new File[]{mp4,first,second})if(f!=null)f.delete();}
    }
    static final class Pcm{
        final short[] samples;final int n,rate,channels;
        Pcm(short[] b,int n,int r,int c){samples=b;this.n=n;rate=r;channels=c;}
        long durationUs(){return (long)(n/channels)*SECOND/rate;}
        float[] energies(int fps){
            int count=Math.max(1,(int)((durationUs()*fps+SECOND-1)/SECOND));float[] result=new float[count];
            for(int i=0;i<count;i++){int p=(int)((long)i*rate/fps)*channels,z=Math.min(n,(int)((long)(i+1)*rate/fps)*channels);double a=0;
                for(int j=p;j<z;j+=channels){for(int k=0;k<channels;k++){double v=samples[j+k]/32768.0;a+=v*v;}}
                result[i]=z<=p?0:(float)Math.sqrt(a/(z-p));
            }
            return result;
        }
    }
    static Pcm decode(Context c,Uri source,long from,long len,Report r)throws Exception{
        try(Extract h=new Extract(c,source)){
            MediaExtractor x=h.x;int ai=track(x,"audio/");
            if(ai<0)throw new IOException("El archivo no contiene audio.");
            MediaFormat format=x.getTrackFormat(ai);String mime=format.getString(MediaFormat.KEY_MIME);
            int rate=integer(format,MediaFormat.KEY_SAMPLE_RATE,0),channels=integer(format,MediaFormat.KEY_CHANNEL_COUNT,0);
            if(rate<8000||rate>96000||channels<1||channels>2)throw new IOException("El audio debe ser mono o estéreo, de 8 a 96 kHz.");
            long whole=format.containsKey(MediaFormat.KEY_DURATION)?format.getLong(MediaFormat.KEY_DURATION):Long.MAX_VALUE;
            if(whole<=from)throw new IOException("El inicio está fuera de la canción.");
            len=Math.min(len,whole-from);
            short[] result=new short[(int)Math.min(Integer.MAX_VALUE-8,(len*rate+SECOND-1)/SECOND*channels)];
            format.setInteger(MediaFormat.KEY_PCM_ENCODING,AudioFormat.ENCODING_PCM_16BIT);
            x.selectTrack(ai);x.seekTo(from,MediaExtractor.SEEK_TO_PREVIOUS_SYNC);
            int high=0;long next=0,limit=from+len;
            try(Codec decoder=new Codec(mime,false)){
                decoder.c.configure(format,null,null,0);decoder.start();
                MediaCodec.BufferInfo b=new MediaCodec.BufferInfo();
                boolean pushed=false,drained=false;long busyAt=System.nanoTime();
                while(!drained){
                    r.check();boolean advance=false;
                    if(!pushed){
                        int i=decoder.c.dequeueInputBuffer(3000);
                        if(i>=0){
                            ByteBuffer in=decoder.c.getInputBuffer(i);in.clear();long at=x.getSampleTime();
                            int n=at<0||at>limit+250_000?-1:x.readSampleData(in,0);
                            if(n<0){
                                decoder.c.queueInputBuffer(i,0,0,next,MediaCodec.BUFFER_FLAG_END_OF_STREAM);pushed=true;
                            }else{
                                sampleFlags(x);
                                decoder.c.queueInputBuffer(i,0,n,at,0);next=at;
                                x.advance();
                            }
                            advance=true;
                        }
                    }
                    int j=decoder.c.dequeueOutputBuffer(b,5000);
                    if(j==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                        MediaFormat output=decoder.c.getOutputFormat();
                        if(integer(output,MediaFormat.KEY_SAMPLE_RATE,rate)!=rate||integer(output,MediaFormat.KEY_CHANNEL_COUNT,channels)!=channels||
                           integer(output,MediaFormat.KEY_PCM_ENCODING,AudioFormat.ENCODING_PCM_16BIT)!=AudioFormat.ENCODING_PCM_16BIT)throw new IOException("El teléfono no abrió esta variante de audio; prueba AAC o MP3 estéreo.");
                        advance=true;
                    }else if(j>=0){
                        if(b.size>0){
                            ByteBuffer bytes=decoder.c.getOutputBuffer(j).duplicate().order(ByteOrder.nativeOrder());
                            bytes.position(b.offset);bytes.limit(b.offset+b.size);
                            ShortBuffer buf=bytes.slice().order(ByteOrder.nativeOrder()).asShortBuffer();
                            long base=Math.round((b.presentationTimeUs-from)*rate/1e6)*channels;
                            if(base<result.length&&base+buf.remaining()>0){
                                int sk=(int)Math.max(0,-base);buf.position(sk);
                                int at=(int)Math.max(0,base),n=Math.min(buf.remaining(),result.length-at);
                                if(n>0){buf.get(result,at,n);high=Math.max(high,at+n);}
                            }
                        }
                        drained=(b.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
                        decoder.c.releaseOutputBuffer(j,false);advance=true;
                    }
                    if(advance)busyAt=System.nanoTime();
                    else if(System.nanoTime()-busyAt>12*SECOND*1000L)throw new IOException("El decodificador de audio dejó de responder.");
                }
            }
            high-=high%channels;
            if(high==0)throw new IOException("No se pudo leer el audio en ese tramo.");
            return new Pcm(result,high,rate,channels);
        }
    }

    static void encodeAudio(Pcm pcm,File out,Report r)throws Exception{
        MediaFormat f=MediaFormat.createAudioFormat("audio/mp4a-latm",pcm.rate,pcm.channels);
        f.setInteger(MediaFormat.KEY_AAC_PROFILE,MediaCodecInfo.CodecProfileLevel.AACObjectLC);f.setInteger(MediaFormat.KEY_BIT_RATE,128000);
        try(Codec enc=new Codec("audio/mp4a-latm",true);Mux mux=new Mux(out)){
            enc.c.configure(f,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);enc.start();
            boolean inputDone=false,outputDone=false;int at=0,track=-1,packets=0;long busyAt=System.nanoTime();
            MediaCodec.BufferInfo b=new MediaCodec.BufferInfo();
            while(!outputDone){
                r.check();boolean work=false;
                if(!inputDone){
                    int i=enc.c.dequeueInputBuffer(2500);
                    if(i>=0){
                        long pts=(long)(at/pcm.channels)*SECOND/pcm.rate;
                        ByteBuffer in=enc.c.getInputBuffer(i).order(ByteOrder.nativeOrder());in.clear();
                        int n=Math.min(pcm.n-at,(in.remaining()/2/pcm.channels)*pcm.channels);
                        if(at<pcm.n&&n==0)throw new IOException("El codificador no acepta muestras de audio.");
                        if(n>0){in.asShortBuffer().put(pcm.samples,at,n);at+=n;}
                        else inputDone=true;
                        enc.c.queueInputBuffer(i,0,n*2,pts,inputDone?MediaCodec.BUFFER_FLAG_END_OF_STREAM:0);
                        work=true;
                    }
                }
                int j=enc.c.dequeueOutputBuffer(b,5000);
                if(j==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){track=mux.m.addTrack(enc.c.getOutputFormat());mux.start();work=true;}
                else if(j>=0){
                    if(b.size>0&&(b.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                        if(track<0)throw new IOException("El formato AAC no se pudo iniciar.");
                        ByteBuffer data=enc.c.getOutputBuffer(j);data.position(b.offset);data.limit(b.offset+b.size);
                        b.presentationTimeUs=Math.max(0,b.presentationTimeUs);
                        mux.m.writeSampleData(track,data,b);packets++;
                    }
                    outputDone=(b.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;enc.c.releaseOutputBuffer(j,false);work=true;
                }
                if(work)busyAt=System.nanoTime();
                else if(System.nanoTime()-busyAt>12*SECOND*1000L)throw new IOException("El codificador AAC dejó de responder.");
            }
            if(packets==0)throw new IOException("No se codificaron muestras de audio.");
            mux.finish();
        }
    }
}
