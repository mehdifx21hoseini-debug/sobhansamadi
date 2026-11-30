"""Eight persistent shard drivers. The server owns rate limits and exclusive chunk leases."""
import concurrent.futures,json,os,subprocess,threading,time
BASE='https://sobhansamadi.mehdifx21hoseini.workers.dev'
SHARDS=8

def request(shard):
    url=f'{BASE}/admin/telegram-broadcast-drain?shards={SHARDS}&shard={shard}&parallel=3'
    config='url = '+json.dumps(url)+'\nheader = '+json.dumps('x-admin-key: '+os.environ['WORKER_ADMIN_KEY'])+'\nrequest = "POST"\nsilent\nshow-error\nmax-time = 240\n'
    r=subprocess.run(['curl','--config','-','--fail-with-body'],input=config,text=True,capture_output=True)
    if r.returncode:raise RuntimeError('Worker request failed')
    return json.loads(r.stdout)

def drain(shard,deadline,stop):
    failures=0
    while time.monotonic()<deadline and not stop.is_set():
        try:r=request(shard);failures=0
        except (RuntimeError,ValueError):
            failures+=1
            if failures>=6:return{'transport_stopped':True}
            stop.wait(min(45,5*failures));continue
        if not r.get('ok'):raise RuntimeError('Worker rejected shard drain')
        if r.get('paused'):
            stop.set();return r
        if r.get('idle') or r.get('done') or r.get('shard_done'):return r
        delay=max(.05,float(r.get('retry_after',0))+1 if r.get('retry_after') else .05)
        while delay>0 and time.monotonic()<deadline and not stop.is_set():
            part=min(45,delay);stop.wait(part);delay-=part
    return {'budget_ended':True}

def main():
    assert os.environ.get('WORKER_ADMIN_KEY'),'Worker admin key not configured'
    deadline=time.monotonic()+6000;stop=threading.Event()
    with concurrent.futures.ThreadPoolExecutor(max_workers=SHARDS) as pool:
        futures=[pool.submit(drain,n,deadline,stop) for n in range(SHARDS)]
        results=[f.result() for f in futures]
    print('Shard workers:',SHARDS,'Successful recipients:',max((r.get('sent',0) for r in results),default=0),'Delivered messages:',max((r.get('messages_sent',0) for r in results),default=0),'Paused:',stop.is_set())
    if stop.is_set() or all(r.get('idle') or r.get('done') or r.get('shard_done') for r in results):return
    subprocess.run(['gh','workflow','run','telegram-broadcast-fast.yml','--ref','main'],check=True,capture_output=True)
    print('Persisted work handed to a continuation job.')
if __name__=='__main__':main()
