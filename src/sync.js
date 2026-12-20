import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const need = ['COC_API_TOKEN','COC_CLAN_TAG','SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'];
for (const k of need) if (!process.env[k]) throw new Error('Missing ' + k);
const clanTag = process.env.COC_CLAN_TAG[0] === '#' ? process.env.COC_CLAN_TAG : '#' + process.env.COC_CLAN_TAG;
const tag = x => encodeURIComponent(String(x || '').startsWith('#') ? String(x) : '#' + x);
const norm = x => String(x || '').replace(/^#/,'').toUpperCase();
const arr = x => Array.isArray(x) ? x : [];
const num = x => x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x);
const stamp = x => {
  if (!x) return null;
  const m = String(x).match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/);
  return m ? new Date(Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6])).toISOString() : null;
};
const db = createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{autoRefreshToken:false,persistSession:false}});
const pause = ms => new Promise(r=>setTimeout(r,ms));
async function api(path) {
  let last;
  for (let i=1;i<=4;i++) {
    try {
      const r = await fetch('https://cocproxy.royaleapi.dev/v1'+path,{headers:{Authorization:'Bearer '+process.env.COC_API_TOKEN,Accept:'application/json'},signal:AbortSignal.timeout(20000)});
      if (r.ok) return r.json();
      const e = new Error('CoC API '+r.status+' '+path+' '+(await r.text()).slice(0,400)); e.status=r.status;
      if (![429,500,502,503,504].includes(r.status)) throw e;
      last=e; await pause(i*1500);
    } catch(e) { last=e; if (e.status && ![429,500,502,503,504].includes(e.status)) throw e; if(i<4) await pause(i*1000); }
  }
  throw last;
}
const get = {
  clan:()=>api('/clans/'+tag(clanTag)),
  war:()=>api('/clans/'+tag(clanTag)+'/currentwar'),
  log:()=>api('/clans/'+tag(clanTag)+'/warlog?limit=100'),
  capital:()=>api('/clans/'+tag(clanTag)+'/capitalraidseasons?limit=100'),
  cwl:()=>api('/clans/'+tag(clanTag)+'/currentwar/leaguegroup'),
  cwlWar:t=>api('/clanwarleagues/wars/'+tag(t)),
  player:t=>api('/players/'+tag(t))
};
async function write(table,rows,key) {
  if (!rows.length) return;
  const {error}=await db.from(table).upsert(rows,{onConflict:key});
  if(error) throw new Error(table+': '+error.message);
}
async function add(table,rows) {
  if(!rows.length)return;
  const {error}=await db.from(table).insert(rows);
  if(error)throw new Error(table+': '+error.message);
}
async function log(job,status,start,rows,errorText=null) {
  const end=new Date();
  const {error}=await db.from('coc_sync_run').insert({job,status,started_at:start.toISOString(),finished_at:end.toISOString(),duration_ms:end-start,rows_written:rows,error:errorText});
  if(error)console.error('Could not write sync log: '+error.message);
}
async function run(name,fn) {
  const start=new Date();
  try { const result=await fn(); const partial=!!(result && result.profileFailures>0); const summary=result && typeof result==='object' ? Object.fromEntries(Object.entries(result).filter(([k])=>k!=='roster')) : result; await log(name,partial?'partial':'success',start,summary); console.log(JSON.stringify({job:name,status:partial?'partial':'success',result:summary})); return result; }
  catch(e) { await log(name,'error',start,null,e.message); console.error(name,e); throw e; }
}
function member(m,ct) {
  return {clan_tag:ct,player_tag:m.tag,name:m.name,role:m.role||null,town_hall_level:num(m.townHallLevel),exp_level:num(m.expLevel),
    clan_rank:num(m.clanRank),previous_clan_rank:num(m.previousClanRank),league_id:num(m.league&&m.league.id),
    league_name:m.league&&m.league.name||null,league_icon_url:m.league&&m.league.iconUrls&&m.league.iconUrls.medium||null,
    trophies:num(m.trophies),builder_base_trophies:num(m.builderBaseTrophies),donations:num(m.donations),
    donations_received:num(m.donationsReceived),in_clan:true,left_at:null,last_seen_at:new Date().toISOString(),updated_at:new Date().toISOString(),raw:m};
}
function profile(p) {
  const l=p.league||{}, b=p.builderBaseLeague||{};
  return {player_tag:p.tag,name:p.name,town_hall_level:num(p.townHallLevel),town_hall_weapon_level:num(p.townHallWeaponLevel),
    exp_level:num(p.expLevel),trophies:num(p.trophies),best_trophies:num(p.bestTrophies),builder_hall_level:num(p.builderHallLevel),
    builder_base_trophies:num(p.builderBaseTrophies),best_builder_base_trophies:num(p.bestBuilderBaseTrophies),
    attack_wins:num(p.attackWins),defense_wins:num(p.defenseWins),war_stars:num(p.warStars),donations:num(p.donations),
    donations_received:num(p.donationsReceived),clan_capital_contributions:num(p.clanCapitalContributions),
    war_preference:p.warPreference||null,role:p.role||null,league_id:num(l.id),league_name:l.name||null,
    builder_base_league_id:num(b.id),builder_base_league_name:b.name||null,clan_tag:p.clan&&p.clan.tag||clanTag,
    clan_name:p.clan&&p.clan.name||null,is_in_clan:!!p.clan,troops:p.troops||[],heroes:p.heroes||[],
    hero_equipment:p.heroEquipment||[],spells:p.spells||[],achievements:p.achievements||[],labels:p.labels||[],
    player_house:p.playerHouse||null,updated_at:new Date().toISOString(),raw:p};
}
function warData(w,source,warTag=null,season=null,round=null) {
  const own=norm(w.clan&&w.clan.tag)===norm(clanTag)?w.clan:norm(w.opponent&&w.opponent.tag)===norm(clanTag)?w.opponent:null;
  if(!own)return null;
  const opp=own===w.clan?w.opponent:w.clan, ownMembers=arr(own.members), oppMembers=arr(opp&&opp.members);
  const id=warTag?'cwl:'+norm(warTag):'war:'+norm(clanTag)+':'+String(w.startTime||w.endTime||w.preparationStartTime||'unknown').replace(/[^a-zA-Z0-9_-]/g,'_');
  const row={war_id:id,source,war_type:w.warType||(warTag?'cwl':null),state:w.state||null,team_size:num(w.teamSize||ownMembers.length),
    attacks_per_member:num(w.attacksPerMember),preparation_start_time:stamp(w.preparationStartTime),start_time:stamp(w.startTime),end_time:stamp(w.endTime),
    clan_tag:own.tag,clan_name:own.name,clan_level:num(own.clanLevel),clan_attacks:num(own.attacks),clan_stars:num(own.stars),
    clan_destruction:num(own.destructionPercentage),clan_exp_earned:num(own.expEarned),opponent_tag:opp&&opp.tag||null,
    opponent_name:opp&&opp.name||null,opponent_level:num(opp&&opp.clanLevel),opponent_attacks:num(opp&&opp.attacks),
    opponent_stars:num(opp&&opp.stars),opponent_destruction:num(opp&&opp.destructionPercentage),opponent_exp_earned:num(opp&&opp.expEarned),
    result:w.result||null,battle_modifiers:w.battleModifier||null,cwl_season:season,cwl_round:round,cwl_war_tag:warTag,updated_at:new Date().toISOString(),raw:w};
  const members=[],attacks=[];
  for(const [side,list] of [['clan',ownMembers],['opponent',oppMembers]]) {
    for(const m of list) {
      const ma=arr(m.attacks);
      const other=side==='clan'?oppMembers:ownMembers;
      const incoming=other.flatMap(enemy=>arr(enemy.attacks).filter(a=>a.defenderTag===m.tag));
      members.push({war_id:id,side,player_tag:m.tag,name:m.name,town_hall_level:num(m.townhallLevel||m.townHallLevel),
        map_position:num(m.mapPosition),attacks_used:ma.length,stars_scored:ma.reduce((s,a)=>s+(num(a.stars)||0),0),
        destruction_caused:ma.reduce((s,a)=>s+(num(a.destructionPercentage)||0),0),opponent_attacks:incoming.length,
        best_opponent_attack:incoming.slice().sort((a,b)=>(num(b.destructionPercentage)||0)-(num(a.destructionPercentage)||0))[0]||null,raw:m});
      ma.forEach((a,i)=>{
        const d=[...ownMembers,...oppMembers].find(x=>x.tag===a.defenderTag);
        attacks.push({war_id:id,side,attacker_tag:m.tag,attack_seq:num(a.order)||i+1,attacker_name:m.name,attacker_position:num(m.mapPosition),
          defender_tag:a.defenderTag||null,defender_name:a.defenderName||(d&&d.name)||null,defender_position:num(d&&d.mapPosition),
          stars:num(a.stars),destruction_percentage:num(a.destructionPercentage),duration:num(a.duration)});
      });
    }
  }
  return {row,members,attacks};
}
async function syncClan() {
  const c=await get.clan(), at=new Date().toISOString(), roster=arr(c.memberList);
  await write('coc_clan',[{clan_tag:c.tag,name:c.name,description:c.description||null,clan_level:num(c.clanLevel),
    clan_points:num(c.clanPoints),builder_base_points:num(c.clanBuilderBasePoints),capital_points:num(c.clanCapitalPoints),
    required_trophies:num(c.requiredTrophies),required_builder_base_trophies:num(c.requiredBuilderBaseTrophies),
    required_townhall_level:num(c.requiredTownhallLevel),war_frequency:c.warFrequency||null,war_league_id:num(c.warLeague&&c.warLeague.id),
    war_league_name:c.warLeague&&c.warLeague.name||null,capital_league_id:num(c.capitalLeague&&c.capitalLeague.id),
    capital_league_name:c.capitalLeague&&c.capitalLeague.name||null,location_id:num(c.location&&c.location.id),
    location_name:c.location&&c.location.name||null,location_country_code:c.location&&c.location.countryCode||null,
    member_count:num(c.members),war_wins:num(c.warWins),war_ties:num(c.warTies),war_losses:num(c.warLosses),
    war_win_streak:num(c.warWinStreak),is_war_log_public:c.isWarLogPublic??null,badge_url:c.badgeUrls&&c.badgeUrls.large||null,
    labels:c.labels||[],updated_at:at,raw:c}],'clan_tag');
  await add('coc_clan_snapshot',[{clan_tag:c.tag,captured_at:at,clan_points:num(c.clanPoints),capital_points:num(c.clanCapitalPoints),
    builder_base_points:num(c.clanBuilderBasePoints),clan_level:num(c.clanLevel),member_count:num(c.members),war_wins:num(c.warWins),
    war_ties:num(c.warTies),war_losses:num(c.warLosses),war_win_streak:num(c.warWinStreak),raw:c}]);
  await write('coc_member',roster.map(m=>member(m,c.tag)),'clan_tag,player_tag');
  const {data:old,error}=await db.from('coc_member').select('player_tag').eq('clan_tag',c.tag).eq('in_clan',true);
  if(error)throw error;
  const present=new Set(roster.map(m=>m.tag)), gone=(old||[]).map(x=>x.player_tag).filter(t=>!present.has(t));
  if(gone.length) { const {error:e}=await db.from('coc_member').update({in_clan:false,left_at:at,updated_at:at}).eq('clan_tag',c.tag).in('player_tag',gone); if(e)throw e; }
  await add('coc_member_snapshot',roster.map(m=>({clan_tag:c.tag,player_tag:m.tag,name:m.name,captured_at:at,role:m.role||null,
    town_hall_level:num(m.townHallLevel),exp_level:num(m.expLevel),clan_rank:num(m.clanRank),trophies:num(m.trophies),
    builder_base_trophies:num(m.builderBaseTrophies),donations:num(m.donations),donations_received:num(m.donationsReceived),raw:m})));
  return {roster,snapshotAt:at,clanRows:1,memberRows:roster.length,departures:gone.length};
}
async function syncProfiles(roster,snapshotAt) {
  let saved=0,failed=0;
  for(const m of roster) {
    try {
      const p=await get.player(m.tag), row=profile(p);
      await write('coc_player',[row],'player_tag');
      await add('coc_player_snapshot',[{player_tag:p.tag,name:p.name,captured_at:snapshotAt,town_hall_level:num(p.townHallLevel),
        exp_level:num(p.expLevel),trophies:num(p.trophies),best_trophies:num(p.bestTrophies),builder_base_trophies:num(p.builderBaseTrophies),
        attack_wins:num(p.attackWins),defense_wins:num(p.defenseWins),war_stars:num(p.warStars),donations:num(p.donations),
        donations_received:num(p.donationsReceived),clan_capital_contributions:num(p.clanCapitalContributions),
        hero_levels:Object.fromEntries(arr(p.heroes).map(h=>[h.name,h.level])),raw:p}]);
      if(p.clanCapitalContributions!=null) {
        await add('coc_capital_contribution_snapshot',[{clan_tag:clanTag,player_tag:p.tag,player_name:p.name,
          contribution:num(p.clanCapitalContributions),observed_at:snapshotAt,source:'player_profile_api',raw:{tag:p.tag}}]);
        const {error:e}=await db.from('coc_member').update({clan_capital_contributions:num(p.clanCapitalContributions)}).eq('clan_tag',clanTag).eq('player_tag',p.tag);
        if(e)throw e;
        const {error:s}=await db.from('coc_member_snapshot').update({clan_capital_contributions:num(p.clanCapitalContributions)})
          .eq('clan_tag',clanTag).eq('player_tag',p.tag).eq('captured_at',snapshotAt);
        if(s)throw s;
      }
      saved++;
    } catch(e) { failed++; console.error('Player '+m.tag+': '+e.message); }
    await pause(180);
  }
  return {profilesSaved:saved,profileFailures:failed};
}
async function syncWars() {
  let wars=0,members=0,attacks=0,summaries=0;
  const current=await get.war();
  if(current&&current.state!=='notInWar') {
    const d=warData(current,'currentwar');
    if(d) { await write('coc_war',[d.row],'war_id');await write('coc_war_member',d.members,'war_id,side,player_tag');await write('coc_war_attack',d.attacks,'war_id,side,attacker_tag,attack_seq');wars++;members+=d.members.length;attacks+=d.attacks.length; }
  }
  const history=await get.log();
  for(const w of arr(history.items)) {
    const d=warData({...w,state:'warEnded'},'warlog');
    if(d) { await write('coc_war',[d.row],'war_id');wars++;summaries++; }
  }
  return {wars,members,attacks,summaryOnlyWarLogRows:summaries};
}
async function syncCwl() {
  let g;
  try { g=await get.cwl(); } catch(e) { if(e.status===404)return {state:'not_in_cwl'}; throw e; }
  if(!g||g.state==='notInWar')return {state:g&&g.state||'not_in_cwl'};
  const season=g.season||'unknown';
  await write('coc_cwl_group',[{season,state:g.state||null,clans:g.clans||[],rounds:g.rounds||[],
    war_count:arr(g.rounds).reduce((s,r)=>s+arr(r.warTags).filter(t=>t&&t!=='#0').length,0),raw:g}],'season');
  let wars=0,members=0,attacks=0,failures=0;
  for(const [i,r] of arr(g.rounds).entries()) for(const wt of arr(r.warTags)) {
    if(!wt||wt==='#0')continue;
    try {
      const d=warData(await get.cwlWar(wt),'cwl',wt,season,i+1);
      if(d) { await write('coc_war',[d.row],'war_id');await write('coc_war_member',d.members,'war_id,side,player_tag');await write('coc_war_attack',d.attacks,'war_id,side,attacker_tag,attack_seq');wars++;members+=d.members.length;attacks+=d.attacks.length; }
    } catch(e) { failures++;console.error('CWL '+wt+': '+e.message); }
    await pause(180);
  }
  return {season,wars,members,attacks,warFetchFailures:failures};
}
async function syncCapital() {
  const res=await get.capital();let seasons=0,members=0,districts=0;
  for(const raid of arr(res.items)) {
    const id='capital:'+norm(clanTag)+':'+String(raid.startTime||raid.endTime||'unknown').replace(/[^a-zA-Z0-9_-]/g,'_');
    await write('coc_capital_raid',[{raid_id:id,state:raid.state||null,start_time:stamp(raid.startTime),end_time:stamp(raid.endTime),
      capital_total_loot:num(raid.capitalTotalLoot),raids_completed:num(raid.raidsCompleted),total_attacks:num(raid.totalAttacks),
      enemy_districts_destroyed:num(raid.enemyDistrictsDestroyed),offensive_reward:num(raid.offensiveReward),
      defensive_reward:num(raid.defensiveReward),participants_count:arr(raid.members).length,raw:raid}],'raid_id');
    const rows=arr(raid.members).map(m=>({raid_id:id,player_tag:m.tag,name:m.name,attacks:num(m.attacks)||0,
      attack_limit:num(m.attackLimit)||0,bonus_attack_limit:num(m.bonusAttackLimit)||0,
      capital_resources_looted:num(m.capitalResourcesLooted)||0,raw:m}));
    await write('coc_capital_raid_member',rows,'raid_id,player_tag');members+=rows.length;
    const defs=[];let seq=0;
    for(const entry of arr(raid.attackLog)) for(const d of arr(entry.districts)) {
      defs.push({raid_id:id,defense_seq:++seq,defender_tag:entry.defender&&entry.defender.tag||'unknown',
        defender_name:(entry.defender&&entry.defender.name||'Unknown')+' / '+(d.name||'Unknown'),
        destruction_percentage:num(d.destructionPercent),attacks:arr(d.attacks).length,raw:{defender:entry.defender||{},district:d}});
    }
    await write('coc_capital_raid_defense',defs,'raid_id,defense_seq');districts+=defs.length;seasons++;
  }
  return {seasons,members,districts};
}
async function audit() {
  const names=['coc_clan','coc_clan_snapshot','coc_member','coc_member_snapshot','coc_player','coc_player_snapshot','coc_war','coc_war_member','coc_war_attack','coc_cwl_group','coc_capital_raid','coc_capital_raid_member','coc_capital_raid_defense','coc_capital_contribution_snapshot','coc_sync_run'];
  const counts={};
  for(const t of names) { const {count,error}=await db.from(t).select('*',{count:'exact',head:true}); if(error)throw new Error('Audit '+t+': '+error.message);counts[t]=count||0; }
  const recent=await db.from('coc_sync_run').select('job,status,started_at,error').order('started_at',{ascending:false}).limit(20);
  if(recent.error)throw recent.error;
  const checks=[
    ['clan_present',counts.coc_clan>0,'Clan master row count: '+counts.coc_clan],
    ['roster_present',counts.coc_member>0,'Member rows: '+counts.coc_member],
    ['member_history_present',counts.coc_member_snapshot>0,'Member snapshots: '+counts.coc_member_snapshot],
    ['profiles_present',counts.coc_player>0,'Player profiles: '+counts.coc_player],
    ['war_table_wired',true,'War rows: '+counts.coc_war+' (zero is valid outside war history availability)'],
    ['capital_table_wired',true,'Capital raid rows: '+counts.coc_capital_raid+' (API history may be empty)'],
    ['recent_jobs_healthy',!(recent.data||[]).some(x=>x.status!=='success'),'Recent non-success jobs: '+(recent.data||[]).filter(x=>x.status!=='success').length]
  ].map(([code,ok,detail])=>({code,status:ok?'pass':'warning',detail,checked_at:new Date().toISOString(),details:{counts}}));
  const {error}=await db.from('coc_data_quality_check').insert(checks);if(error)throw error;
  return {counts,checks};
}
async function main() {
  if(process.argv.includes('--audit')) { await run('daily-integrity-audit',audit);return; }
  const c=await run('clan-and-roster',syncClan);
  await run('player-profiles',()=>syncProfiles(c.roster,c.snapshotAt));
  await run('wars-and-warlog',syncWars);
  await run('clan-war-league',syncCwl);
  await run('capital-raid-weekends',syncCapital);
  await run('post-sync-integrity-audit',audit);
}
main().catch(e=>{console.error('[fatal]',e);process.exitCode=1;});
