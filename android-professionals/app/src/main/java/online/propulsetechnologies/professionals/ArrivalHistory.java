package online.propulsetechnologies.professionals;

import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;

/** One delivery history for foreground, scheduled and push arrivals. Stored per signed-in account. */
final class ArrivalHistory {
    private final LinkedHashSet<String> seen=new LinkedHashSet<>();
    ArrivalHistory(String saved){
        add(Arrays.asList(saved.split(",")));
    }
    int add(List<String> ids){
        int count=0;
        for(String id:ids){
            if(id!=null&&id.matches("[1-9][0-9]{0,18}")&&seen.add(id))count++;
        }
        while(seen.size()>512)seen.remove(seen.iterator().next());
        return count;
    }
    String save(){return String.join(",",seen);}
}
