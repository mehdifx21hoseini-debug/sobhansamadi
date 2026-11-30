"""Drive the persisted, owner-confirmed queue. Never log messages or recipient IDs."""
import json, os, subprocess, time
BASE = 'https://sobhansamadi.mehdifx21hoseini.workers.dev'
def request():
    key=os.environ['WORKER_ADMIN_KEY']
    config='url = '+json.dumps(BASE+'/admin/telegram-broadcast-drain?shards=1&shard=0&parallel=1')+'\nheader = '+json.dumps('x-admin-key: '+key)+'\nrequest = "POST"\nsilent\nshow-error\nmax-time = 240\n'
    result=subprocess.run(['curl','--config','-','--fail-with-body'],input=config,text=True,capture_output=True)
    if result.returncode: raise RuntimeError('Worker request failed')
    return json.loads(result.stdout)
def main():
    assert os.environ.get('WORKER_ADMIN_KEY'), 'Worker admin key is not configured'
    end=time.monotonic()+6000
    failures=0
    while time.monotonic()<end:
        try:
            r=request(); failures=0
        except (RuntimeError,ValueError):
            failures+=1
            if failures>=6: raise RuntimeError('Repeated worker failures; persisted queue will resume on recovery cron')
            time.sleep(min(45,5*failures));continue
        if not r.get('ok'): raise RuntimeError('Worker rejected broadcast drain')
        if r.get('idle') or r.get('paused') or r.get('done'):
            print('Queue idle, paused, or complete. Remaining:',r.get('remaining',0),'Sent:',r.get('sent',0),'Uncertain:',r.get('uncertain',0))
            return
        # The Worker paces actual work. Do not add a second fixed delay per batch.
        wait=float(r['retry_after'])+1 if r.get('retry_after') else (0 if r.get('processed') else .2)
        while wait>0 and time.monotonic()<end:
            step=min(45,wait);time.sleep(step);wait-=step
    # A bounded job hands off safely; the database lease prevents overlapping sends.
    subprocess.run(['gh','workflow','run','telegram-broadcast.yml','--ref','main'],check=True,capture_output=True)
    print('Continuation requested; queue remains persisted.')
if __name__=='__main__': main()
