package online.propulsetechnologies.professionals;
import java.util.Arrays;

public final class ArrivalHistoryTest {
    public static void main(String[] args){
        ArrivalHistory phone=new ArrivalHistory("");
        assert phone.add(Arrays.asList("100","100","bad","0",null))==1;
        assert phone.add(Arrays.asList("101"))==1; // Another real lead arrives immediately
        assert phone.add(Arrays.asList("101","100"))==0; // Same batch from poll
        phone=new ArrivalHistory(phone.save());
        assert phone.add(Arrays.asList("101","102"))==1;
        for(int n=103;n<720;n++)assert phone.add(Arrays.asList(String.valueOf(n)))==1;
        assert phone.save().split(",").length==512;
        assert new ArrivalHistory("").add(Arrays.asList("101"))==1;
        System.out.println("PASS consecutive leads, duplicate delivery, restart, account reset and bounded history");
    }
}
