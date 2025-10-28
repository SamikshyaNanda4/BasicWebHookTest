const express=require('express');
const axios=require('axios')
const app=express()



const PORT=3003;
let webhookData=[];
let subscribers=[];//Stores webhook enpoints to notify

app.use(express.json())

app.get("/health",(req,res)=>{
    res.json({
        status:"ok"
    })
})

app.post("/webhook",(req,res)=>{
    console.log('Webhook recieved here from the Subscriber/s!');
    const  {event,data,timestamp=new Date().toISOString()}=req.body;

    const webhookEvent={
        id:webhookData.length+1,
        event,
        data,
        timestamp,
        recievedAt:new Date().toISOString()
    }

    webhookData.push(webhookEvent);
    console.log(`Webhooks event->${event} stored in webhookData`)

    res.status(200).json({
        success:true,
        message:`Webhook recieved successfully`,
        eventId:webhookEvent.id
    })
})


//Register a subscriber
app.post("/subscriber",(req,res)=>{
    const {webhookUrl,events=['*']}=req.body;
    if(!webhookUrl){
        res.status(400).json({
            success:false,
            message:`Webhook URL is required`
        })
    }

    const subscriber={
        id:subscribers.length+1,
        webhookUrl,
        events,
        createdAt:new Date().toISOString()
    }

    subscribers.push(subscriber)
    console.log("New subscriber created ! ")

    res.status(201).json({
    success: true,
    subscriberId: subscriber.id
  });

})


//Simulate an event that triggers the webhooks
app.post('/simulate-event',async(req,res)=>{
    const {event,data}=req.body;
    if(!event){
        return res.status(400).json({
            success:false,
            message:`Event is required!`
        })
    }
    
    try{
        const results=await notifySubscribers(event,data);
        res.json({
            success:true,
            message:`Event ${event} triggered`,
            Notification:results
        })
    }catch(error){
        res.status(500).json({
            success:false,
            error:  `Failed to notify all targeted subscribers!`
        })
    }
    

})

//Actual Axios implementations
async function  notifySubscribers(event,data){
    const eventPayload={
        event,
        data,
        timestamp:new Date().toISOString(),
        source:'main-server'
    }

    const results=[];
    for(const sub of subscribers){
        if(sub.events.includes['*'] || sub.events.includes(event)){
            try{
                console.log(`Notifying ${sub.webhookUrl} about ${event}`)
                //ACTUAL AXIOS CALL
                const response=await axios.post(sub.webhookUrl,eventPayload,{
                    timeout:5000,//5 sec timeout,
                    headers:{
                        'Content-Type':'application/json',
                        'User-Agent':'Webhook-Server/1.0'
                    }

                })
                results.push({
                    subscriber:sub.webhookUrl,
                    status:'success',
                    statusCode:response.status,
                    response:response.data
                })
                console.log(`Successfully notified ${sub.webhookUrl}!`)


            }catch(error){
                console.error(`❌ Failed to notify ${subscriber.webhookUrl}:`, error.message);
        
                results.push({
                subscriber: sub.webhookUrl,
                status: 'error',
                error: error.message,
                statusCode: error?.response?.status
                 });
            }
        }

        return results;
    }
}


  // Get all webhook events
app.get('/webhooks', (req, res) => {
  res.json({
    total: webhookData.length,
    events: webhookData
  });
});

// Get all subscribers
app.get('/subscribers', (req, res) => {
  res.json({
    total: subscribers.length,
    subscribers: subscribers
  });
});

app.listen(PORT,()=>{
    console.log("App is listening on PORT "+PORT)
})