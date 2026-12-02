package cl.sosayon.clipstudio;

final class ClipLogic {
    private ClipLogic(){}
    static int palette(String prompt){
        String p=java.text.Normalizer.normalize(prompt==null?"":prompt,java.text.Normalizer.Form.NFD)
                .replaceAll("\\p{M}","").toLowerCase(java.util.Locale.ROOT);
        if(p.matches("(?s).*(dorado|calido|ambar|atardecer|\\boro\\b|gold).*"))return 1;
        if(p.matches("(?s).*(neon|morado|futuris|viol[eé]ta|purple).*"))return 2;
        if(p.matches("(?s).*(minimal|limpio|sobrio|blanco).*"))return 3;
        return 0;
    }
    /** Valor sugerido, no detección de estructura musical. */
    static long suggest(float[] energy,long availableUs,long requestedUs){
        if(energy==null||energy.length==0||requestedUs<=0)return 0;
        int width=(int)Math.max(1,Math.min(energy.length,(requestedUs*20+999_999)/1_000_000L));
        if(width==energy.length||availableUs<=requestedUs)return 0;
        double sum=0;for(int i=0;i<width;i++)sum+=energy[i];
        double best=sum;int at=0;
        for(int i=width;i<energy.length;i++){
            sum+=energy[i]-energy[i-width];
            int j=i-width+1;
            if(sum>best+1e-4&&j*50_000L+requestedUs<=availableUs){best=sum;at=j;}
        }
        return at*50_000L;
    }
}
