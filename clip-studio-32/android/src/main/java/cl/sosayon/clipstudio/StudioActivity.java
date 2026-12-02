package cl.sosayon.clipstudio;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.database.Cursor;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

public final class StudioActivity extends Activity {
    static final int VIDEO=10, AUDIO=11, PHOTO=12, SAVE=13;
    static final int FG=0xfff3f4ff, MUTE=0xffb6bbd4, BG=0xff111322, PANEL=0xff1e2237, ACCENT=0xffadf5d5;
    final ExecutorService worker=Executors.newSingleThreadExecutor();
    Uri video,audio,photo;
    File result; String exportMime,exportName;
    volatile boolean canceled; boolean busy;
    LinearLayout root; EditText start,seconds,title,prompt;
    TextView videoLabel,audioLabel,photoLabel,status;
    Button musicButton,cutButton,coverButton,coverBButton,batchButton,saveButton,autoButton,cancelButton;
    ProgressBar bar;

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().setStatusBarColor(BG); getWindow().setNavigationBarColor(BG);
        getWindow().getDecorView().setSystemUiVisibility(0);
        ScrollView scroll=new ScrollView(this);scroll.setBackgroundColor(BG); scroll.setFillViewport(true);
        if(android.os.Build.VERSION.SDK_INT>=35) {
            scroll.setOnApplyWindowInsetsListener((v,in)->{
                android.graphics.Insets i=in.getInsets(android.view.WindowInsets.Type.systemBars()|android.view.WindowInsets.Type.displayCutout()|android.view.WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);return in;
            });
        }
        root=new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setPadding(dp(22),dp(22),dp(22),dp(32)); scroll.addView(root);
        setContentView(scroll);
        label(root,"32SOSAYON   /   TALLER LOCAL",12,ACCENT,true);
        label(root,"Clip Studio 32",32,FG,true);
        label(root,"Tu música. Tu imagen. Tus Shorts.",17,MUTE,false);
        LinearLayout one=card("01  MATERIAL");
        label(one,"Elige archivos propios o autorizados. No hay cuenta, nube ni descargas externas.",14,MUTE,false);
        videoLabel=pick(one,"Elegir video MP4", "Sin video seleccionado",VIDEO,"video/mp4");
        audioLabel=pick(one,"Elegir canción", "Sin canción · formato compatible con Android",AUDIO,"audio/*");
        photoLabel=pick(one,"Elegir retrato", "Sin retrato · opcional para la portada",PHOTO,"image/*");
        LinearLayout two=card("02  EDICIÓN");
        label(two,"Título para el videoclip y la portada. No modifica tus archivos.",14,MUTE,false);
        title=field(two,"Título de tu canción",false,"");
        prompt=field(two,"Estilo: nocturno, dorado, neón o minimal",false,"");
        prompt.setFilters(new InputFilter[]{new InputFilter.LengthFilter(180)});
        label(two,"La consigna elige la paleta. No genera rostros nuevos ni usa IA en el teléfono.",13,MUTE,false);
        LinearLayout row=new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL);two.addView(row);
        LinearLayout left=new LinearLayout(this);left.setOrientation(LinearLayout.VERTICAL);left.setPadding(0,0,dp(8),0);
        LinearLayout right=new LinearLayout(this);right.setOrientation(LinearLayout.VERTICAL);
        row.addView(left,new LinearLayout.LayoutParams(0,-2,1));row.addView(right,new LinearLayout.LayoutParams(0,-2,1));
        label(left,"Inicio (segundos)",13,MUTE,false);label(right,"Duración (5–24 s)",13,MUTE,false);
        start=field(left,"Inicio (s)",true,"0");
        seconds=field(right,"Duración (s)",true,"12");
        autoButton=button(two,"Sugerir tramo de la canción",false,this::suggest);
        label(two,"Busca un tramo con más energía en los primeros 35 s. Es una sugerencia por volumen, no IA ni detección de estribillo.",13,MUTE,false);
        LinearLayout three=card("03  EXPORTAR");
        batchButton=button(three,"Crear paquete con mi consigna",true,()->run("batch"));
        label(three,"Encuentra el tramo, exporta un videoclip y dos portadas distintas en un ZIP.",13,MUTE,false);
        musicButton=button(three,"Videoclip con mi canción",true,()->run("music"));
        label(three,"Retrato animado al pulso real de tu canción. MP4 vertical de 576 × 1024 a 24 fps.",13,MUTE,false);
        cutButton=button(three,"Recortar mi video MP4",false,()->run("cut"));
        label(three,"Conserva formato y audio originales. El inicio se ajusta al fotograma clave anterior.",13,MUTE,false);
        coverButton=button(three,"Portada A · retrato a pantalla completa",false,()->run("coverA"));
        coverBButton=button(three,"Portada B · imagen enmarcada",false,()->run("coverB"));
        label(three,"JPG de 1080 × 1920: usa el retrato o una imagen del video en el segundo indicado.",13,MUTE,false);
        bar=new ProgressBar(this,null,android.R.attr.progressBarStyleHorizontal);bar.setMax(100);bar.setVisibility(View.GONE);three.addView(bar,new LinearLayout.LayoutParams(-1,dp(16)));
        status=label(three,"Sin exportación todavía.",14,MUTE,false);
        cancelButton=button(three,"Cancelar proceso",false,()->{canceled=true;status.setText("Cancelando…");});cancelButton.setVisibility(View.GONE);
        saveButton=button(three,"Guardar archivo…",true,this::save);saveButton.setEnabled(false);
        if(b!=null) restore(b);
    }
    int dp(float f){return (int)(getResources().getDisplayMetrics().density*f+.5f);}
    GradientDrawable shape(int color,int radius){GradientDrawable g=new GradientDrawable();g.setColor(color);g.setCornerRadius(dp(radius));return g;}
    TextView label(LinearLayout l,String s,int sp,int c,boolean bold){
        TextView t=new TextView(this);t.setText(s);t.setTextSize(sp);t.setTextColor(c);if(bold)t.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.bottomMargin=dp(5);l.addView(t,p);return t;
    }
    LinearLayout card(String name){
        LinearLayout c=new LinearLayout(this);c.setOrientation(LinearLayout.VERTICAL);c.setPadding(dp(15),dp(15),dp(15),dp(14));c.setBackground(shape(PANEL,16));
        LinearLayout.LayoutParams p=new LinearLayout.LayoutParams(-1,-2);p.topMargin=dp(17);root.addView(c,p);label(c,name,14,ACCENT,true);return c;
    }
    Button button(LinearLayout l,String s,boolean strong,Runnable r){
        Button b=new Button(this);b.setText(s);b.setTextSize(14);b.setAllCaps(false);b.setTypeface(Typeface.create("sans-serif-medium",Typeface.NORMAL));b.setTextColor(strong?BG:FG);
        b.setBackgroundTintList(ColorStateList.valueOf(strong?ACCENT:0xff373d58));b.setOnClickListener(v->r.run());
        l.addView(b,new LinearLayout.LayoutParams(-1,dp(49)));return b;
    }
    EditText field(LinearLayout l,String hint,boolean number,String value){
        EditText e=new EditText(this);e.setHint(hint);e.setText(value);e.setTextColor(FG);e.setHintTextColor(MUTE);e.setTextSize(15);
        e.setContentDescription(hint);e.setSingleLine(true);e.setInputType(number?InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL:InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(number?10:65)});l.addView(e,new LinearLayout.LayoutParams(-1,dp(47)));return e;
    }
    TextView pick(LinearLayout l,String buttonText,String initial,int code,String type){
        button(l,buttonText,false,()->{
            if(busy)return;
            Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).setType(type).addCategory(Intent.CATEGORY_OPENABLE);
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            try {startActivityForResult(i,code);}catch(Exception ex){status.setText("El selector de archivos no está disponible.");}
        });
        return label(l,initial,12,MUTE,false);
    }
    String display(Uri u) {
        if(u==null)return "Sin archivo seleccionado";
        try(Cursor c=getContentResolver().query(u,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){if(c!=null&&c.moveToFirst()){String n=c.getString(0);if(n!=null&&!n.isEmpty())return n;}}
        catch(Exception ignored){}
        return "Archivo seleccionado";
    }
    @Override protected void onActivityResult(int req,int code,Intent i){
        super.onActivityResult(req,code,i);
        if(code!=RESULT_OK||i==null||i.getData()==null)return;
        Uri u=i.getData();
        if(req==SAVE){copyResult(u);return;}
        try{getContentResolver().takePersistableUriPermission(u,Intent.FLAG_GRANT_READ_URI_PERMISSION);}catch(SecurityException ignored){}
        if(req==VIDEO){video=u;videoLabel.setText(display(u));}
        if(req==AUDIO){audio=u;audioLabel.setText(display(u));}
        if(req==PHOTO){photo=u;photoLabel.setText(display(u));}
    }
    @Override protected void onSaveInstanceState(Bundle b){
        super.onSaveInstanceState(b);b.putString("video",video==null?null:video.toString());b.putString("audio",audio==null?null:audio.toString());b.putString("photo",photo==null?null:photo.toString());
        b.putString("start",start.getText().toString());b.putString("seconds",seconds.getText().toString());b.putString("title",title.getText().toString());b.putString("prompt",prompt.getText().toString());
        b.putString("result",result==null?null:result.getName());b.putString("mime",exportMime);b.putString("name",exportName);
    }
    void restore(Bundle b){
        for(String n:new String[]{"video","audio","photo"})if(b.getString(n)!=null){Uri u=Uri.parse(b.getString(n));if(n.equals("video")){video=u;videoLabel.setText(display(u));}if(n.equals("audio")){audio=u;audioLabel.setText(display(u));}if(n.equals("photo")){photo=u;photoLabel.setText(display(u));}}
        start.setText(b.getString("start","0"));seconds.setText(b.getString("seconds","12"));title.setText(b.getString("title",""));prompt.setText(b.getString("prompt",""));
        String f=b.getString("result");if(f!=null&&f.matches("studio-[A-Za-z0-9._-]+")){File c=new File(getCacheDir(),f);if(c.isFile()){result=c;exportMime=b.getString("mime");exportName=b.getString("name");saveButton.setEnabled(true);status.setText("Exportación preparada. Puedes guardarla.");}}
    }
    @Override protected void onDestroy(){canceled=true;worker.shutdownNow();super.onDestroy();}
    long us(EditText e,long min,long max,String field){
        try{double s=Double.parseDouble(e.getText().toString().trim().replace(',','.'));if(!Double.isFinite(s)||s<min/1e6||s>max/1e6)throw new Exception();return Math.round(s*1e6);}
        catch(Exception ex){throw new IllegalArgumentException("Revisa "+field+".");}
    }
    void lock(boolean on){
        busy=on;canceled=false;bar.setVisibility(on?View.VISIBLE:View.GONE);cancelButton.setVisibility(on?View.VISIBLE:View.GONE);
        musicButton.setEnabled(!on);cutButton.setEnabled(!on);coverButton.setEnabled(!on);coverBButton.setEnabled(!on);batchButton.setEnabled(!on);autoButton.setEnabled(!on);saveButton.setEnabled(!on&&result!=null);
    }
    MediaWork.Report reporter(){return new MediaWork.Report(){
        public void progress(int p,String s){runOnUiThread(()->{bar.setProgress(p);status.setText(s);});}
        public void check()throws InterruptedException{if(canceled||Thread.currentThread().isInterrupted())throw new InterruptedException("Cancelado");}
    };}
    void run(String action){
        if(busy)return;final Uri v=video,a=audio!=null?audio:video,p=photo;
        final boolean jpg=action.startsWith("cover"), zip=action.equals("batch");
        if((action.equals("music")||zip)&&(a==null||p==null)){status.setText("Para crear el videoclip elige tu canción y tu retrato.");return;}
        if(action.equals("cut")&&v==null){status.setText("Elige un video MP4.");return;}
        if(jpg&&v==null&&p==null){status.setText("Elige un retrato o un video para la portada.");return;}
        final long from,len;
        try{from=us(start,0,21_600_000_000L,"el inicio");len=jpg?0:us(seconds,5_000_000,24_000_000,"la duración (5–24 s)");}
        catch(Exception ex){status.setText(ex.getMessage());return;}
        final String t=title.getText().toString().trim();final int palette=ClipLogic.palette(prompt.getText().toString());
        lock(true);status.setText("Preparando…");
        worker.execute(()->{
            File tmp=null;
            try{
                tmp=File.createTempFile("studio-","."+ (jpg?"jpg":zip?"zip":"mp4"),getCacheDir());
                MediaWork.Report rep=reporter();
                String outcome;
                if(zip)outcome=MediaWork.packageClip(this,a,p,t,len,tmp,rep,palette);
                else if(action.equals("music"))outcome=MediaWork.visualizer(this,a,p,t,from,len,tmp,rep,palette);
                else if(action.equals("cut"))outcome=MediaWork.trim(this,v,from,len,tmp,rep);
                else outcome=MediaWork.cover(this,v,p,t,from,tmp,rep,palette,action.equals("coverB"));
                rep.check();if(tmp.length()<256)throw new IOException("No se creó un archivo válido.");
                File finished=tmp;
                runOnUiThread(()->{if(isDestroyed()){finished.delete();return;}if(result!=null&&!result.equals(finished))result.delete();result=finished;exportMime=jpg?"image/jpeg":zip?"application/zip":"video/mp4";exportName=filename(t,jpg,action);lock(false);status.setText(outcome+" Elige «Guardar archivo…».");});
            }catch(Exception ex){if(tmp!=null)tmp.delete();failure(ex);}
        });
    }
    void suggest(){
        if(busy)return;if(audio==null&&video==null){status.setText("Elige una canción o un MP4 con audio.");return;}
        final Uri a=audio!=null?audio:video;final long len;
        try{len=us(seconds,5_000_000,24_000_000,"la duración (5–24 s)");}catch(Exception ex){status.setText(ex.getMessage());return;}
        lock(true);status.setText("Analizando la energía de tu canción…");
        worker.execute(()->{try{double s=MediaWork.suggest(this,a,len,reporter())/1e6;runOnUiThread(()->{lock(false);start.setText(String.format(Locale.ROOT,"%.2f",s));status.setText("Inicio sugerido: "+start.getText()+" s. Escúchalo y ajústalo a tu gusto; no se exportó nada.");});}
        catch(Exception ex){failure(ex);}});
    }
    void failure(Exception ex){
        String s=ex instanceof InterruptedException?"Proceso cancelado.":ex.getLocalizedMessage();
        if(s==null||s.trim().isEmpty())s="No se completó el proceso en este teléfono.";
        final String msg=s.substring(0,Math.min(320,s.length()));
        runOnUiThread(()->{if(!isDestroyed()){lock(false);status.setText(msg);}});
    }
    static String filename(String t,boolean jpg,String type){
        String s=java.text.Normalizer.normalize(t,java.text.Normalizer.Form.NFD).replaceAll("\\p{M}","").replaceAll("[^A-Za-z0-9]+","-").replaceAll("^-+|-+$","");
        if(s.isEmpty())s="32sosayon";
        if(type.equals("batch"))return s+"-paquete.zip";
        return s+"-"+(jpg?(type.equals("coverB")?"portada-B":"portada-A"):type.equals("music")?"videoclip":"recorte")+"."+ (jpg?"jpg":"mp4");
    }
    void save(){
        if(result==null||busy)return;
        Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(exportMime).addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE,exportName);
        try {startActivityForResult(i,SAVE);}catch(Exception ex){status.setText("No se pudo abrir el selector para guardar.");}
    }
    void copyResult(Uri dest){
        if(result==null||busy)return;File f=result; lock(true);
        worker.execute(()->{
            try(InputStream in=new FileInputStream(f);OutputStream out=getContentResolver().openOutputStream(dest,"w")){
                if(out==null)throw new IOException("No se puede escribir en ese destino.");
                byte[] bytes=new byte[65536];int n=0;long total=0;MediaWork.Report rep=reporter();
                while((n=in.read(bytes))!=-1){rep.check();out.write(bytes,0,n);total+=n;rep.progress((int)(100*total/f.length()),"Guardando…");}
                out.flush();
            }catch(Exception ex){failure(ex);return;}
            runOnUiThread(()->{lock(false);status.setText("Archivo guardado: "+display(dest));});
        });
    }
}
