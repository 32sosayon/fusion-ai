package cl.sosayon.clipstudio;

import android.graphics.Bitmap;
import android.media.*;
import android.opengl.*;
import android.os.Build;
import android.view.Surface;
import java.io.*;
import java.nio.*;

final class VideoWriter {
    private static final int W=MediaWork.W,H=MediaWork.H,FPS=MediaWork.FPS;
    private static final long NS=1_000_000_000L;
    static void write(CoverArt art,MediaWork.Pcm pcm,File audio,File out,MediaWork.Report report)throws Exception{
        MediaFormat spec=MediaFormat.createVideoFormat("video/avc",W,H);
        spec.setInteger(MediaFormat.KEY_COLOR_FORMAT,MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface);
        spec.setInteger(MediaFormat.KEY_BIT_RATE,2500000);spec.setInteger(MediaFormat.KEY_FRAME_RATE,FPS);spec.setInteger(MediaFormat.KEY_I_FRAME_INTERVAL,1);
        if(Build.VERSION.SDK_INT>=29)spec.setInteger(MediaFormat.KEY_MAX_B_FRAMES,0);
        try(MediaWork.Codec codec=new MediaWork.Codec("video/avc",true);
            MediaWork.Extract a=new MediaWork.Extract(audio);MediaWork.Mux mux=new MediaWork.Mux(out)){
            MediaCodec enc=codec.c;
            enc.configure(spec,null,null,MediaCodec.CONFIGURE_FLAG_ENCODE);
            int audioIn=MediaWork.track(a.x,"audio/");if(audioIn<0)throw new IOException("No quedó una pista de sonido AAC.");
            a.x.selectTrack(audioIn);int audioOut=mux.m.addTrack(a.x.getTrackFormat(audioIn));
            Surface target=enc.createInputSurface();Bitmap frame=null;
            try{
                codec.start();frame=Bitmap.createBitmap(W,H,Bitmap.Config.ARGB_8888);
                try(Gl gl=new Gl(target)){
                    float[] wave=pcm.energies(FPS);int total=wave.length;
                    boolean[] eos={false};int[] vtrack={-1};int[] writes={0};
                    MediaCodec.BufferInfo b=new MediaCodec.BufferInfo();
                    float level=0f;
                    for(int i=0;i<total;i++){
                        report.check();drain(enc,mux,b,vtrack,eos,writes,0);
                        if(eos[0])throw new IOException("El codificador se cerró antes de tiempo.");
                        level=.78f*level+.22f*Math.min(1,3.5f*wave[i]);
                        art.draw(frame,(float)i/Math.max(1,total-1),level,wave,i,true);
                        gl.send(frame,(long)i*NS/FPS);
                        if(i%8==0)report.progress(22+i*64/total,"Dibujando videoclip · "+(i+1)+"/"+total);
                    }
                    enc.signalEndOfInputStream();
                    long t=System.nanoTime();
                    while(!eos[0]){
                        report.check();drain(enc,mux,b,vtrack,eos,writes,8000);
                        if(System.nanoTime()-t>15*NS)throw new IOException("El codificador de video no terminó.");
                    }
                    if(vtrack[0]<0||writes[0]==0||!mux.started)throw new IOException("El teléfono no generó cuadros H.264.");
                    report.progress(90,"Uniendo el videoclip con tu audio…");ByteBuffer data=null;int ap=0;
                    for(;;){
                        report.check();long at=a.x.getSampleTime();if(at<0||at>=pcm.durationUs())break;
                        data=MediaWork.sized(data,a.x.getSampleSize());int n=a.x.readSampleData(data,0);
                        if(n<=0)break;
                        b.set(0,n,at,MediaWork.sampleFlags(a.x));mux.m.writeSampleData(audioOut,data,b);ap++;
                        if(!a.x.advance())break;
                    }
                    if(ap==0)throw new IOException("No se encontraron datos de audio en la exportación.");
                    mux.finish();
                }
            }finally{if(frame!=null)frame.recycle();target.release();}
        }
    }
    static void drain(MediaCodec enc,MediaWork.Mux mux,MediaCodec.BufferInfo b,int[] tv,boolean[] eos,int[] writes,long timeout)throws IOException{
        while(!eos[0]){
            int i=enc.dequeueOutputBuffer(b,timeout);timeout=0;
            if(i==MediaCodec.INFO_TRY_AGAIN_LATER)return;
            if(i==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED){
                if(tv[0]>=0)throw new IOException("El formato de video cambió durante la exportación.");
                tv[0]=mux.m.addTrack(enc.getOutputFormat());mux.start();
            }else if(i>=0){
                if(b.size>0&&(b.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                    if(tv[0]<0)throw new IOException("El códec no entregó su formato H.264.");
                    ByteBuffer data=enc.getOutputBuffer(i);data.position(b.offset);data.limit(b.offset+b.size);
                    mux.m.writeSampleData(tv[0],data,b);writes[0]++;
                }
                eos[0]=(b.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
                enc.releaseOutputBuffer(i,false);
            }
        }
    }
    private static final class Gl implements AutoCloseable{
        static final int RECORDABLE=0x3142;
        EGLDisplay display=EGL14.EGL_NO_DISPLAY;
        EGLContext context=EGL14.EGL_NO_CONTEXT;
        EGLSurface window=EGL14.EGL_NO_SURFACE;
        int program,texture,xy,uv,unit;
        boolean textureReady;
        final FloatBuffer xyuv=ByteBuffer.allocateDirect(64).order(ByteOrder.nativeOrder()).asFloatBuffer();
        Gl(Surface target)throws IOException{
            xyuv.put(new float[]{-1,-1,0,1, 1,-1,1,1, -1,1,0,0, 1,1,1,0}).position(0);
            try{
                display=EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY);
                if(display==EGL14.EGL_NO_DISPLAY||!EGL14.eglInitialize(display,new int[1],0,new int[1],0))throw new IOException("OpenGL no está disponible.");
                int[] attr={EGL14.EGL_RED_SIZE,8,EGL14.EGL_GREEN_SIZE,8,EGL14.EGL_BLUE_SIZE,8,EGL14.EGL_RENDERABLE_TYPE,EGL14.EGL_OPENGL_ES2_BIT,
                        EGL14.EGL_SURFACE_TYPE,EGL14.EGL_WINDOW_BIT,RECORDABLE,1,EGL14.EGL_NONE};
                EGLConfig[] configs=new EGLConfig[1];int[] n=new int[1];
                if(!EGL14.eglChooseConfig(display,attr,0,configs,0,1,n,0)||n[0]==0)throw new IOException("No hay una configuración gráfica compatible con MP4.");
                context=EGL14.eglCreateContext(display,configs[0],EGL14.EGL_NO_CONTEXT,new int[]{EGL14.EGL_CONTEXT_CLIENT_VERSION,2,EGL14.EGL_NONE},0);
                if(context==EGL14.EGL_NO_CONTEXT)throw new IOException("No se pudo crear el contexto OpenGL.");
                window=EGL14.eglCreateWindowSurface(display,configs[0],target,new int[]{EGL14.EGL_NONE},0);
                if(window==EGL14.EGL_NO_SURFACE||!EGL14.eglMakeCurrent(display,window,window,context))throw new IOException("No se pudo usar la superficie del codificador.");
                int vs=shader(GLES20.GL_VERTEX_SHADER,"attribute vec2 p; attribute vec2 t; varying vec2 u; void main(){gl_Position=vec4(p,0.,1.);u=t;}");
                int fs=shader(GLES20.GL_FRAGMENT_SHADER,"precision mediump float; varying vec2 u; uniform sampler2D tex; void main(){gl_FragColor=texture2D(tex,u);}");
                program=GLES20.glCreateProgram();GLES20.glAttachShader(program,vs);GLES20.glAttachShader(program,fs);GLES20.glLinkProgram(program);
                GLES20.glDeleteShader(vs);GLES20.glDeleteShader(fs);
                GLES20.glGetProgramiv(program,GLES20.GL_LINK_STATUS,n,0);if(n[0]!=GLES20.GL_TRUE)throw new IOException("No se pudo inicializar la composición gráfica.");
                xy=GLES20.glGetAttribLocation(program,"p");uv=GLES20.glGetAttribLocation(program,"t");unit=GLES20.glGetUniformLocation(program,"tex");
                GLES20.glGenTextures(1,n,0);texture=n[0];GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,texture);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MIN_FILTER,GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_MAG_FILTER,GLES20.GL_LINEAR);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_S,GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D,GLES20.GL_TEXTURE_WRAP_T,GLES20.GL_CLAMP_TO_EDGE);
                GLES20.glViewport(0,0,W,H);
            }catch(IOException|RuntimeException e){close();throw e;}
        }
        static int shader(int type,String src)throws IOException{
            int id=GLES20.glCreateShader(type);GLES20.glShaderSource(id,src);GLES20.glCompileShader(id);
            int[] s=new int[1];GLES20.glGetShaderiv(id,GLES20.GL_COMPILE_STATUS,s,0);
            if(s[0]!=GLES20.GL_TRUE){GLES20.glDeleteShader(id);throw new IOException("No se pudo compilar el compositor gráfico.");}
            return id;
        }
        void send(Bitmap image,long pts)throws IOException{
            GLES20.glUseProgram(program);GLES20.glActiveTexture(GLES20.GL_TEXTURE0);GLES20.glBindTexture(GLES20.GL_TEXTURE_2D,texture);
            if(textureReady)GLUtils.texSubImage2D(GLES20.GL_TEXTURE_2D,0,0,0,image);
            else{GLUtils.texImage2D(GLES20.GL_TEXTURE_2D,0,image,0);textureReady=true;}
            GLES20.glUniform1i(unit,0);
            xyuv.position(0);GLES20.glVertexAttribPointer(xy,2,GLES20.GL_FLOAT,false,16,xyuv);GLES20.glEnableVertexAttribArray(xy);
            xyuv.position(2);GLES20.glVertexAttribPointer(uv,2,GLES20.GL_FLOAT,false,16,xyuv);GLES20.glEnableVertexAttribArray(uv);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP,0,4);
            if(GLES20.glGetError()!=GLES20.GL_NO_ERROR||!EGLExt.eglPresentationTimeANDROID(display,window,pts)||!EGL14.eglSwapBuffers(display,window))
                throw new IOException("El teléfono no pudo grabar un cuadro del videoclip.");
        }
        public void close(){
            if(display!=EGL14.EGL_NO_DISPLAY){
                if(window!=EGL14.EGL_NO_SURFACE&&context!=EGL14.EGL_NO_CONTEXT){if(texture!=0)GLES20.glDeleteTextures(1,new int[]{texture},0);if(program!=0)GLES20.glDeleteProgram(program);}
                EGL14.eglMakeCurrent(display,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_SURFACE,EGL14.EGL_NO_CONTEXT);
                if(window!=EGL14.EGL_NO_SURFACE)EGL14.eglDestroySurface(display,window);
                if(context!=EGL14.EGL_NO_CONTEXT)EGL14.eglDestroyContext(display,context);
                EGL14.eglReleaseThread();EGL14.eglTerminate(display);display=EGL14.EGL_NO_DISPLAY;
            }
        }
    }
}
