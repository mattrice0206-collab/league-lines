// Builds lines.json from the ESPN league. Run by GitHub Actions.
import fs from 'node:fs';
const {LEAGUE='1077016915',SEASON='2026',ESPN_S2,SWID,FORCE}=process.env;
const SD=25,VIG=1.045; // typical weekly swing of a team score; house edge
async function espn(q){
  const r=await fetch(`https://lm-api-reads.fantasy.espn.com/apis/v3/games/ffl/seasons/${SEASON}/segments/0/leagues/${LEAGUE}?${q}`,
    {headers:ESPN_S2?{Cookie:`espn_s2=${ESPN_S2}; SWID=${SWID}`}:{}});
  if(!r.ok)throw Error('ESPN returned '+r.status+(r.status===401?' (add the ESPN_S2 and SWID secrets)':''));
  return r.json();
}
// normal cumulative distribution
const cdf=z=>{const t=1/(1+.2316419*Math.abs(z)),p=.3989423*Math.exp(-z*z/2)*t*(.3193815+t*(-.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return z>0?1-p:p};
const money=p=>{const q=Math.min(.97,p*VIG),n=Math.round((q>=.5?q/(1-q):(1-q)/q)*20)*5;return q>=.5?-n:n};

const base=await espn('view=mTeam&view=mSettings&view=mStatus');
const mp=base.status.currentMatchupPeriod;
const weeks=base.settings.scheduleSettings.matchupPeriods?.[mp]||[mp];
const sp=Math.min(Math.max(base.scoringPeriodId,weeks[0]),weeks.at(-1));
const live=await espn(`view=mMatchup&view=mMatchupScore&view=mRoster&view=mScoreboard&scoringPeriodId=${sp}`);
const left=weeks.filter(w=>w>=sp).length;
const side=s=>{
  const t=base.teams.find(t=>t.id===s.teamId);
  const entries=s.rosterForCurrentScoringPeriod?.entries||live.teams.find(t=>t.id===s.teamId)?.roster?.entries||[];
  const proj=entries.filter(e=>e.lineupSlotId!==20&&e.lineupSlotId!==21).reduce((a,e)=>a+(e.playerPoolEntry.player.stats?.find(x=>x.scoringPeriodId===sp&&x.statSourceId===1&&x.statSplitTypeId===1)?.appliedTotal||0),0);
  const banked=weeks.filter(w=>w<sp).reduce((a,w)=>a+(s.pointsByScoringPeriod?.[w]||0),0);
  return{id:t.id,name:t.name||`${t.location} ${t.nickname}`,abbrev:t.abbrev,logo:t.logo,score:s.totalPointsLive??s.totalPoints??0,expect:banked+proj*left};
};
let old;try{old=JSON.parse(fs.readFileSync('lines.json'))}catch{}
const games=live.schedule.filter(m=>m.matchupPeriodId===mp&&m.away).map(m=>{
  const away=side(m.away),home=side(m.home),prev=old?.week===mp&&old.season===SEASON&&old.games.find(g=>g.id===m.id);
  // lines freeze once the matchup has points on the board
  const locked=!FORCE&&prev&&(prev.locked||away.score>0||home.score>0);
  let line;
  if(locked)line={total:prev.total,away:{ml:prev.away.ml,spread:prev.away.spread},home:{ml:prev.home.ml,spread:prev.home.spread}};
  else{
    const diff=away.expect-home.expect,p=cdf(diff/(SD*Math.SQRT2*Math.sqrt(left)));
    const spread=Math.round(diff*2)/2;
    line={total:Math.floor(away.expect+home.expect)+.5,away:{ml:money(p),spread:-spread||0},home:{ml:money(1-p),spread:spread||0}};
  }
  const{expect:_a,...a}=away,{expect:_h,...h}=home;
  return{id:m.id,locked:!!locked,final:!!m.winner&&m.winner!=='UNDECIDED',total:line.total,away:{...a,...line.away},home:{...h,...line.home}};
});
const out={league:base.settings.name,season:SEASON,week:mp,games};
fs.writeFileSync('lines.json',JSON.stringify(out,null,1));
console.log(`${games.length} games, week ${mp}`);
