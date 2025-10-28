const express=require('express')
const axios=require('axios')

const app=express()

const PORT =3005

let recievedEvents=[]

app.use(express.json())

function processWebhook(event, data) {
  console.log(`🔄 Processing webhook: ${event}`);
  
  switch (event) {
    case 'user.created':
      console.log(`👤 Creating user:`, data);
      break;
    case 'order.placed':
      console.log(`🛒 Processing order:`, data);
      break;
    default:
      console.log(`📦 Processing ${event}:`, data);
  }
}

app.post('/recieve-webhook',(req,res)=>{

    console.log(`External Service Recieved webhook!`)

    const {event,data,timestamp,source}=req.body;

    const recievedEvent={
        id:recievedEvents.length+1,
        event,
        data,
        timestamp,
        source,
        recievedAt:new Date().toDateString()
    }

    recievedEvents.push(recievedEvent)
    console.log(`✅External Service stored ${event} `,data)

    //Process the webhook
    processWebhook(event,data)

    res.status(200).json({
        success:true,
        message:`Webhook processed by external service.`,
        eventId:recievedEvent.id
    })

})

app.post("/send-to-main",async(req,res)=>{
    const {
        event='user.created',
        data={userId:123,name:'John Doe'},
        mainServerUrl='http://localhost:3000/webhook'
    }=req.body;

    try{
        console.log(`Sending webhook to main server: ${event}`)
        const payload={
            event,
            data,
            timestamp:new Date().toISOString(),
            source:'webhook-server'
        }

        //ACTUAL AXIOS CALL TO MAIN SERVER
        const response=await axios.post(mainServerUrl,payload,{
            timeout:5000,
            headers:{
                'Content-Type':'application/json'
            }
        })

        console.log('✅Webhook sent successfully to main server.')
        res.status(200).json({
            success:true,
            message:`Webhook '${event}' sent to main server.` 
        })
    }catch(error){
         console.error('❌ Failed to send webhook:', error.message);
    
    res.status(500).json({ 
      error: 'Failed to send webhook',
      details: error.message ,
      success:false
    });
    }
})

// View received events
app.get('/events', (req, res) => {
  res.json({
    total: receivedEvents.length,
    events: receivedEvents
  });
});


app.listen(PORT, () => {
  console.log(`🌐 Webhook server running on http://localhost:${PORT}`);
});