package cl.sosayon.clipstudio;

final class ClipLogicTest {
    static void check(boolean value,String msg){if(!value)throw new AssertionError(msg);}
    public static void main(String[] a){
        float[] amplitude=new float[700];
        for(int i=170;i<410;i++)amplitude[i]=.72f;
        check(ClipLogic.suggest(amplitude,35_000_000,12_000_000)==8_500_000,"ventana de gran energía");
        check(ClipLogic.suggest(amplitude,5_000_000,12_000_000)==0,"fuente corta");
        check(ClipLogic.suggest(new float[100],5_000_000,3_000_000)==0,"silencio");
        check(ClipLogic.suggest(new float[0],0,7_000_000)==0,"sin muestras");
        check(ClipLogic.palette("cálido y dorado")==1,"paleta ámbar");
        check(ClipLogic.palette("Noche neón")==2,"paleta violeta");
        check(ClipLogic.palette("minimalista")==3,"paleta sobria");
        check(ClipLogic.palette("")==0,"paleta nocturna");
        check(ClipLogic.palette("quiero el coro") == 0, "coro no significa dorado");
        System.out.println("ClipLogic: 9 casos pasan.");
    }
}
