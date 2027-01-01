-- «¿Llego a…?» from the car (specs/route-reach.md, #313): a town list of our own, so that no map service is asked where a town is.
-- Service-role only: RLS on, no policies, no client privileges, the function executable by service_role alone.
-- The function `route-reach` of before this migration keeps working with it. What 0156 made for the geocoder (route_reach_places,
-- route_reach_remember, the row 'nominatim') is left for it, and is no longer used afterwards.
-- Apply with `npx supabase db push`, before deploying the function.

-- 1. The list --------------------------------------------------------------------------

create table public.route_reach_towns (
  id integer primary key,           -- GeoNames' id; negative = added by us
  name text not null,
  folded text not null check (folded ~ '^[a-z0-9]+( [a-z0-9]+)*$'),
  region text,                      -- department, province or state; null = a capital that is its own district
  country text not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  people integer not null default 0 check (people >= 0),
  others text[] not null default '{}'  -- other names it goes by, folded
);

create index route_reach_towns_folded_idx on public.route_reach_towns (folded text_pattern_ops);
create index route_reach_towns_others_idx on public.route_reach_towns using gin (others);

alter table public.route_reach_towns enable row level security;
-- Supabase's default privileges grant ALL on new public tables to anon and authenticated: take them back.
revoke all on public.route_reach_towns from anon, authenticated;

-- 2. Looking a town up -------------------------------------------------------------------
-- Every town that carries one of the names, folded. `match`: 'name' its own, 'other' another name of it, 'start' (Uruguay only) a name
-- that goes on after the one asked. Which of them is meant is decided by the function (pickTowns). Nothing is written.

create function public.route_reach_find(p_names text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_found jsonb;
begin
  if p_names is null or cardinality(p_names) not between 1 and 2
    or exists (select 1 from unnest(p_names) n where n is null or n !~ '^[a-z0-9 ]{2,60}$') then
    raise exception 'route_reach_find: invalid names';
  end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.rank, m.people desc, m.id), '[]'::jsonb) into v_found
  from (
    select f.* from (
      select t.id, t.name, t.folded, t.region, t.country, t.lat, t.lng, t.people, k.rank,
        (array['name', 'other', 'start'])[k.rank] as match
      from public.route_reach_towns t
      cross join lateral (
        select case when t.folded = any (p_names) then 1 when t.others && p_names then 2 else 3 end as rank
      ) k
      where t.folded = any (p_names)
        or t.others && p_names
        or (t.country = 'Uruguay' and t.folded like p_names[1] || ' %')
    ) f
    order by f.rank, f.people desc, f.id
    limit 60
  ) m;
  return v_found;
end;
$$;

revoke execute on function public.route_reach_find(text[]) from public, anon, authenticated;
grant execute on function public.route_reach_find(text[]) to service_role;

-- 3. The towns -----------------------------------------------------------------------------

-- 3478 towns, printed by scripts/geonames-towns.mjs from GeoNames (https://www.geonames.org), files of 2027-01-01, CC BY 4.0
-- (https://creativecommons.org/licenses/by/4.0/). Changes: a selection, the regions' names in Spanish, one town added and one region corrected from Wikidata (CC0).
-- Tabs between: id, name, folded, region, country, lat, lng, people (0 = not known), other names.
truncate public.route_reach_towns;
insert into public.route_reach_towns (id, name, folded, region, country, lat, lng, people, others)
select f[1]::integer, f[2], f[3], nullif(f[4], ''), f[5], f[6]::double precision, f[7]::double precision, f[8]::integer,
  case when f[9] = '' then '{}'::text[] else string_to_array(f[9], ',') end
from regexp_split_to_table($towns$-1	Lago Merín	lago merin	Cerro Largo	Uruguay	-32.7432	-53.2615	0	laguna merin
3384987	Vitória de Santo Antão	vitoria de santo antao	Pernambuco	Brasil	-8.1181	-35.2914	134084	
3385022	Viseu	viseu	Pará	Brasil	-1.1967	-46.1400	58692	
3385088	Vigia	vigia	Pará	Brasil	-0.8583	-48.1417	50832	
3385106	Viçosa do Ceará	vicosa do ceara	Ceará	Brasil	-3.5622	-41.0922	61410	
3385122	Viana	viana	Maranhão	Brasil	-3.2203	-45.0036	51442	
3385538	Vargem Grande	vargem grande	Maranhão	Brasil	-3.5431	-43.9158	57168	
3385742	União dos Palmares	uniao dos palmares	Alagoas	Brasil	-9.1628	-36.0319	65790	
3385899	Tutóia	tutoia	Maranhão	Brasil	-2.7619	-42.2744	59398	
3385935	Tucuruí	tucurui	Pará	Brasil	-3.7658	-49.6792	115144	
3386177	Trairi	trairi	Ceará	Brasil	-3.2778	-39.2689	56291	
3386279	Tomé-Açu	tome acu	Pará	Brasil	-2.4189	-48.1522	67585	
3386361	Timon	timon	Maranhão	Brasil	-5.0942	-42.8367	174465	
3386449	Tianguá	tiangua	Ceará	Brasil	-3.7322	-40.9917	76537	
3386496	Teresina	teresina	Piauí	Brasil	-5.0892	-42.8019	871126	
3386551	Tauá	taua	Ceará	Brasil	-6.0031	-40.2928	59062	
3387115	Surubim	surubim	Pernambuco	Brasil	-7.8331	-35.7547	64120	
3387202	Sousa	sousa	Paraíba	Brasil	-6.7592	-38.2281	67259	
3387296	Sobral	sobral	Ceará	Brasil	-3.6861	-40.3497	216519	
3387786	Serra Talhada	serra talhada	Pernambuco	Brasil	-7.9919	-38.2983	92228	
3388046	Sapé	sape	Paraíba	Brasil	-7.0964	-35.2328	51306	
3388269	São Miguel dos Campos	sao miguel dos campos	Alagoas	Brasil	-9.7811	-36.0936	61797	
3388270	São Miguel do Guamá	sao miguel do guama	Pará	Brasil	-1.6267	-47.4833	59632	
3388368	São Luís	sao luis	Maranhão	Brasil	-2.5297	-44.3028	917237	
3388376	São Lourenço da Mata	sao lourenco da mata	Pernambuco	Brasil	-8.0022	-35.0183	118258	
3388441	São José de Ribamar	sao jose de ribamar	Maranhão	Brasil	-2.5557	-44.0599	259164	
3388713	São Gonçalo do Amarante	sao goncalo do amarante	Río Grande del Norte	Brasil	-5.7933	-35.3294	115838	
3388847	São Félix do Xingu	sao felix do xingu	Pará	Brasil	-6.6447	-51.9950	132138	
3389321	Santa Rita	santa rita	Paraíba	Brasil	-7.1139	-34.9781	149910	
3389353	Santarém	santarem	Pará	Brasil	-2.4431	-54.7083	360871	
3389590	Santa Isabel do Pará	santa isabel do para	Pará	Brasil	-1.2986	-48.1606	71837	
3389609	Santa Inês	santa ines	Maranhão	Brasil	-3.6667	-45.3800	85014	
3389652	Santa Cruz do Capibaribe	santa cruz do capibaribe	Pernambuco	Brasil	-7.9575	-36.2047	104854	
3389860	Salgueiro	salgueiro	Pernambuco	Brasil	-8.0742	-39.1192	65946	
3390160	Russas	russas	Ceará	Brasil	-4.9403	-37.9758	78882	
3390288	Rio Largo	rio largo	Alagoas	Brasil	-9.4783	-35.8533	97435	
3390760	Recife	recife	Pernambuco	Brasil	-8.0539	-34.8811	1653461	
3390901	Quixeramobim	quixeramobim	Ceará	Brasil	-5.1992	-39.2928	82177	
3390907	Quixadá	quixada	Ceará	Brasil	-4.9714	-39.0153	88321	
3391360	Santana	santana	Amapá	Brasil	-0.0382	-51.1748	118803	
3391412	Portel	portel	Pará	Brasil	-1.9356	-50.8211	62945	
3391908	Piripiri	piripiri	Piauí	Brasil	-4.2733	-41.7769	63787	
3392054	Pinheiro	pinheiro	Maranhão	Brasil	-2.5214	-45.0825	83777	
3392167	Picos	picos	Piauí	Brasil	-7.0769	-41.4669	83090	
3392242	Petrolina	petrolina	Pernambuco	Brasil	-9.3986	-40.5008	418444	
3392251	Pesqueira	pesqueira	Pernambuco	Brasil	-8.3578	-36.6964	62722	
3392734	Paulo Afonso	paulo afonso	Bahía	Brasil	-9.4061	-38.2147	119418	
3392740	Paulista	paulista	Pernambuco	Brasil	-7.9408	-34.8731	342167	
3392829	Paudalho	paudalho	Pernambuco	Brasil	-7.8967	-35.1797	56665	
3392887	Patos	patos	Paraíba	Brasil	-7.0244	-37.2800	92575	
3392998	Parnamirim	parnamirim	Río Grande del Norte	Brasil	-5.9156	-35.2628	271713	
3393001	Parnaíba	parnaiba	Piauí	Brasil	-2.9047	-41.7767	170491	
3393008	Parintins	parintins	Amazonas	Brasil	-2.6283	-56.7358	101855	
3393106	Paragominas	paragominas	Pará	Brasil	-2.9956	-47.3549	105550	
3393264	Palmares	palmares	Pernambuco	Brasil	-8.6833	-35.5917	56475	
3393400	Pacatuba	pacatuba	Ceará	Brasil	-3.9842	-38.6203	81524	
3393409	Pacajus	pacajus	Ceará	Brasil	-4.1725	-38.4606	73188	
3393452	Ouricuri	ouricuri	Pernambuco	Brasil	-7.8825	-40.0817	68489	
3393471	Oriximiná	oriximina	Pará	Brasil	-1.7656	-55.8661	74016	
3393536	Olinda	olinda	Pernambuco	Brasil	-8.0089	-34.8553	364717	
3393768	Óbidos	obidos	Pará	Brasil	-1.9175	-55.5181	52306	
3394023	Natal	natal	Río Grande del Norte	Brasil	-5.7950	-35.2094	896708	
3394453	Moreno	moreno	Pernambuco	Brasil	-8.1186	-35.0922	57654	
3394500	Morada Nova	morada nova	Ceará	Brasil	-5.1067	-38.3725	61738	
3394605	Monte Alegre	monte alegre	Pará	Brasil	-2.0008	-54.0810	58162	
3394661	Moju	moju	Pará	Brasil	-1.8839	-48.7689	83182	
3394682	Mossoró	mossoro	Río Grande del Norte	Brasil	-5.1875	-37.3442	264577	
3395062	Maués	maues	Amazonas	Brasil	-3.3836	-57.7186	65040	
3395395	Marechal Deodoro	marechal deodoro	Alagoas	Brasil	-9.7103	-35.8950	62341	
3395449	Maranguape	maranguape	Ceará	Brasil	-3.8908	-38.6856	108622	
3395473	Maracanaú	maracanau	Ceará	Brasil	-3.8767	-38.6256	251613	
3395503	Marabá	maraba	Pará	Brasil	-5.3815	-49.1323	283542	
3395981	Maceió	maceio	Alagoas	Brasil	-9.6658	-35.7353	1031597	
3396016	Macapá	macapa	Amapá	Brasil	0.0389	-51.0664	512902	
3396048	Macaíba	macaiba	Río Grande del Norte	Brasil	-5.8583	-35.3539	81821	
3396266	Limoeiro do Norte	limoeiro do norte	Ceará	Brasil	-5.1456	-38.0981	59890	
3396277	Limoeiro	limoeiro	Pernambuco	Brasil	-7.8747	-35.4503	56510	
3396979	Juruti	juruti	Pará	Brasil	-2.1522	-56.0922	58960	
3397147	Juazeiro do Norte	juazeiro do norte	Ceará	Brasil	-7.2131	-39.3153	305531	
3397154	Juazeiro	juazeiro	Bahía	Brasil	-9.4117	-40.4986	256122	
3397277	João Pessoa	joao pessoa	Paraíba	Brasil	-7.1150	-34.8631	817511	
3397702	Jacundá	jacunda	Pará	Brasil	-4.4470	-49.1156	59842	
3397851	Itupiranga	itupiranga	Pará	Brasil	-5.1347	-49.3267	53355	
3397893	Itacoatiara	itacoatiara	Amazonas	Brasil	-3.1431	-58.4442	113917	
3397909	Itapipoca	itapipoca	Ceará	Brasil	-3.4944	-39.5786	138978	
3397936	Itapecuru Mirim	itapecuru mirim	Maranhão	Brasil	-3.3925	-44.3586	68723	
3397941	Itapagé	itapage	Ceará	Brasil	-3.6867	-39.5861	53067	
3397967	Itaituba	itaituba	Pará	Brasil	-4.2761	-55.9836	135369	
3398115	Ipojuca	ipojuca	Pernambuco	Brasil	-8.3989	-35.0639	105638	
3398269	Imperatriz	imperatriz	Maranhão	Brasil	-5.5264	-47.4917	273110	
3398331	Iguatu	iguatu	Ceará	Brasil	-6.3594	-39.2986	98064	
3398343	Igarapé Miri	igarape miri	Pará	Brasil	-1.9750	-48.9597	64831	
3398352	Igarassu	igarassu	Pernambuco	Brasil	-7.8342	-34.9064	123017	
3398379	Icó	ico	Ceará	Brasil	-6.4011	-38.8622	68303	
3398450	Horizonte	horizonte	Ceará	Brasil	-4.0980	-38.4860	70983	
3398570	Guarabira	guarabira	Paraíba	Brasil	-6.8547	-35.4900	57484	
3398691	Gravatá	gravata	Pernambuco	Brasil	-8.2011	-35.5647	92429	
3398706	Granja	granja	Ceará	Brasil	-3.1203	-40.8261	54962	
3398856	Grajaú	grajau	Maranhão	Brasil	-5.8194	-46.1386	70065	
3398904	Goiana	goiana	Pernambuco	Brasil	-7.5606	-35.0025	85160	
3399058	Garanhuns	garanhuns	Pernambuco	Brasil	-8.8820	-36.5022	151803	
3399415	Fortaleza	fortaleza	Ceará	Brasil	-3.7172	-38.5431	2400000	
3399506	Floriano	floriano	Piauí	Brasil	-6.7669	-43.0225	62036	
3400558	Eusébio	eusebio	Ceará	Brasil	-3.8900	-38.4506	74170	
3400567	Extremoz	extremoz	Río Grande del Norte	Brasil	-5.7056	-35.3072	61635	
3400804	Escada	escada	Pernambuco	Brasil	-8.3592	-35.2236	62174	
3401109	Delmiro Gouveia	delmiro gouveia	Alagoas	Brasil	-9.3886	-37.9992	52809	
3401545	Crato	crato	Ceará	Brasil	-7.2342	-39.4094	139027	
3401548	Crateús	crateus	Ceará	Brasil	-5.1777	-40.6695	75159	
3401703	Coroatá	coroata	Maranhão	Brasil	-4.1300	-44.1242	65544	
3402000	Codó	codo	Maranhão	Brasil	-4.4553	-43.8856	114275	
3402229	Chapadinha	chapadinha	Maranhão	Brasil	-3.7417	-43.3603	80195	
3402360	Ceará-Mirim	ceara mirim	Río Grande del Norte	Brasil	-5.6344	-35.4256	79115	
3402383	Caxias	caxias	Maranhão	Brasil	-4.8589	-43.3561	163546	
3402429	Caucaia	caucaia	Ceará	Brasil	-3.7361	-38.6531	378406	
3402591	Castanhal	castanhal	Pará	Brasil	-1.2939	-47.9264	192256	
3402613	Cascavel	cascavel	Ceará	Brasil	-4.1331	-38.2419	72232	
3402621	Casa Nova	casa nova	Bahía	Brasil	-9.1742	-40.9751	72086	
3402655	Caruaru	caruaru	Pernambuco	Brasil	-8.2833	-35.9761	402290	
3402721	Carpina	carpina	Pernambuco	Brasil	-7.8508	-35.2547	83205	
3403127	Capitão Poço	capitao poco	Pará	Brasil	-1.7464	-47.0594	56506	
3403208	Capanema	capanema	Pará	Brasil	-1.1958	-47.1808	70394	
3403353	Canindé	caninde	Ceará	Brasil	-4.3589	-39.3117	77244	
3403642	Campina Grande	campina grande	Paraíba	Brasil	-7.2306	-35.8811	443911	
3403687	Camocim	camocim	Ceará	Brasil	-2.9022	-40.8411	63907	
3403697	Cametá	cameta	Pará	Brasil	-2.2444	-49.4958	134184	
3403741	Camaragibe	camaragibe	Pernambuco	Brasil	-8.0217	-34.9811	160318	
3404020	Cajazeiras	cajazeiras	Paraíba	Brasil	-6.8903	-38.5553	63239	
3404117	Caicó	caico	Río Grande del Norte	Brasil	-6.4583	-37.0978	61146	
3404545	Cabo de Santo Agostinho	cabo de santo agostinho	Pernambuco	Brasil	-8.2877	-35.0292	216969	
3404558	Cabedelo	cabedelo	Paraíba	Brasil	-6.9811	-34.8339	68767	
3404766	Buíque	buique	Pernambuco	Brasil	-8.6231	-37.1558	53489	
3404817	Breves	breves	Pará	Brasil	-1.6822	-50.4803	116058	
3404862	Brejo da Madre de Deus	brejo da madre de deus	Pernambuco	Brasil	-8.1458	-36.3711	51308	
3405006	Bragança	braganca	Pará	Brasil	-1.0536	-46.7656	132489	
3405616	Boa Viagem	boa viagem	Ceará	Brasil	-5.1275	-39.7322	54577	
3405738	Bezerros	bezerros	Pernambuco	Brasil	-8.2333	-35.7969	65007	
3405792	Benevides	benevides	Pará	Brasil	-1.3614	-48.2447	63567	
3405812	Belo Jardim	belo jardim	Pernambuco	Brasil	-8.3356	-36.4242	84033	
3405870	Belém	belem	Pará	Brasil	-1.4558	-48.5044	1499641	
3405924	Beberibe	beberibe	Ceará	Brasil	-4.1797	-38.1306	53949	
3405940	Bayeux	bayeux	Paraíba	Brasil	-7.1250	-34.9322	97203	
3406196	Barreirinhas	barreirinhas	Maranhão	Brasil	-2.7556	-42.8259	65589	
3406317	Barra do Corda	barra do corda	Maranhão	Brasil	-5.5056	-45.2433	88492	
3406429	Barcarena	barcarena	Pará	Brasil	-1.5058	-48.6258	139076	
3406442	Barbalha	barbalha	Ceará	Brasil	-7.3111	-39.3042	61228	
3406545	Balsas	balsas	Maranhão	Brasil	-7.5325	-46.0356	105974	
3406910	Bacabal	bacabal	Maranhão	Brasil	-4.2325	-44.7816	107755	
3407216	Arcoverde	arcoverde	Pernambuco	Brasil	-8.4189	-37.0539	82487	
3407243	Araripina	araripina	Pernambuco	Brasil	-7.5761	-40.4983	90504	
3407327	Arapiraca	arapiraca	Alagoas	Brasil	-9.7525	-36.6611	243906	
3407357	Araguaína	araguaina	Tocantins	Brasil	-7.1911	-48.2072	183024	
3407407	Aquiraz	aquiraz	Ceará	Brasil	-3.9014	-38.3911	65116	
3407669	Ananindeua	ananindeua	Pará	Brasil	-1.3656	-48.3722	535547	
3407882	Altamira	altamira	Pará	Brasil	-3.2033	-52.2064	138749	
3407980	Alenquer	alenquer	Pará	Brasil	-1.9417	-54.7383	57092	
3408337	Açu	acu	Río Grande del Norte	Brasil	-5.5767	-36.9086	56496	
3408343	Acopiara	acopiara	Ceará	Brasil	-6.0953	-39.4525	54481	
3408368	Acaraú	acarau	Ceará	Brasil	-2.8856	-40.1200	63104	
3408386	Acará	acara	Pará	Brasil	-1.9608	-48.1967	59023	
3408404	Abreu e Lima	abreu e lima	Pernambuco	Brasil	-7.9117	-34.9028	104248	
3408424	Abaetetuba	abaetetuba	Pará	Brasil	-1.7181	-48.8825	158188	
3427213	Zárate	zarate	Buenos Aires	Argentina	-34.0958	-59.0242	99061	general j f uriburu,general jose f uriburu,general uriburu
3427273	Yatayti Calle	yatayti calle	Corrientes	Argentina	-29.0283	-58.9123	2114	yataity calle
3427279	Yapeyú	yapeyu	Corrientes	Argentina	-29.4691	-56.8184	2124	san martin
3427327	Colonia Wanda	colonia wanda	Misiones	Argentina	-25.9734	-54.5630	15529	wanda
3427386	Villa Paranacito	villa paranacito	Entre Ríos	Argentina	-33.7138	-58.6584	3988	paranacito
3427388	Villa Ocampo	villa ocampo	Santa Fe	Argentina	-28.4873	-59.3542	19101	ocampo
3427399	María Grande	maria grande	Entre Ríos	Argentina	-31.6650	-59.8997	7101	villa maria grande
3427404	Villa Mantero	villa mantero	Entre Ríos	Argentina	-32.3984	-58.7461	1526	mantero
3427420	Villa Hernandarias	villa hernandarias	Entre Ríos	Argentina	-31.2310	-59.9846	5375	hernandarias
3427428	Villaguay	villaguay	Entre Ríos	Argentina	-31.8677	-59.0270	32027	
3427431	Villa Gesell	villa gesell	Buenos Aires	Argentina	-37.2639	-56.9730	23257	
3427439	Villa Escolar	villa escolar	Formosa	Argentina	-26.6227	-58.6698	1261	villa escobar navegacion rio bermejo
3427443	Villa Elisa	villa elisa	Entre Ríos	Argentina	-32.1632	-58.4008	9334	
3427453	Villa de Mayo	villa de mayo	Buenos Aires	Argentina	-34.5010	-58.6820	43405	c de mayo
3427454	Villa del Rosario	villa del rosario	Entre Ríos	Argentina	-30.7957	-57.9123	3488	villa rosario
3427474	Valentín Alsina	valentin alsina	Buenos Aires	Argentina	-34.6714	-58.4090	41155	alsina,v alsina,villa alsina
3427511	Verónica	veronica	Buenos Aires	Argentina	-35.3873	-57.3384	0	
3427537	Veinticinco de Mayo	25 de mayo	Misiones	Argentina	-27.3780	-54.7450	5467	
3427581	Uribelarrea	uribelarrea	Buenos Aires	Argentina	-35.1239	-58.8921	1660	
3427582	Urdinarrain	urdinarrain	Entre Ríos	Argentina	-32.6910	-58.8884	7992	
3427593	Ubajay	ubajay	Entre Ríos	Argentina	-31.7951	-58.3151	2334	
3427626	Tristán Suárez	tristan suarez	Buenos Aires	Argentina	-34.8898	-58.5676	27746	t suarez
3427659	Tres Capones	tres capones	Misiones	Argentina	-28.0043	-55.6093	1234	
3427687	Tortuguitas	tortuguitas	Buenos Aires	Argentina	-34.4751	-58.7537	41390	
3427761	Tigre	tigre	Buenos Aires	Argentina	-34.4260	-58.5796	31106	las conchas
3427833	Tandil	tandil	Buenos Aires	Argentina	-37.3287	-59.1369	115877	
3427877	Tacuarendí	tacuarendi	Santa Fe	Argentina	-28.4126	-59.2600	3067	
3427885	Tabossi	tabossi	Entre Ríos	Argentina	-31.8023	-59.9356	1333	tobosy
3427897	Suipacha	suipacha	Buenos Aires	Argentina	-34.7688	-59.6868	9609	
3427994	Sauce de Luna	sauce de luna	Entre Ríos	Argentina	-31.2396	-59.2175	2901	
3428023	Sauce	sauce	Corrientes	Argentina	-30.0855	-58.7873	0	
3428050	Sarandí	sarandi	Buenos Aires	Argentina	-34.6816	-58.3464	60752	
3428067	San Vicente	san vicente	Buenos Aires	Argentina	-35.0249	-58.4241	90021	
3428068	San Vicente	san vicente	Misiones	Argentina	-26.6167	-54.1333	38247	
3428071	Santo Tomé	santo tome	Corrientes	Argentina	-28.5510	-56.0412	22634	
3428075	Santos Lugares	santos lugares	Buenos Aires	Argentina	-34.6031	-58.5407	37267	s lugares
3428079	Santo Pipó	santo pipo	Misiones	Argentina	-27.1415	-55.4094	5447	colonia santo pipo,san pipo
3428123	Santa Teresita	santa teresita	Buenos Aires	Argentina	-36.5406	-56.6929	15213	balneario santa teresa
3428182	Santa Rosa	santa rosa	Corrientes	Argentina	-28.2657	-58.1205	8330	colonia santa rosa,colonia tabay
3428198	Santa Rita	santa rita	Misiones	Argentina	-27.5187	-54.7286	2273	
3428264	Santa María	santa maria	Misiones	Argentina	-27.9349	-55.4074	1687	colonia santa maria,hubbart
3428287	Santa Lucía	santa lucia	Corrientes	Argentina	-28.9898	-59.1008	14056	
3428359	Santa Elena	santa elena	Entre Ríos	Argentina	-30.9443	-59.7883	18410	
3428373	Santa Clara del Mar	santa clara del mar	Buenos Aires	Argentina	-37.8344	-57.5075	16629	
3428424	Santa Anita	santa anita	Entre Ríos	Argentina	-32.1739	-58.7853	1254	aldea santa anita
3428453	Santa Ana	santa ana	Entre Ríos	Argentina	-30.9007	-57.9319	2059	
3428455	Santa Ana	santa ana	Misiones	Argentina	-27.3692	-55.5817	7127	sant ana
3428481	San Salvador	san salvador	Entre Ríos	Argentina	-31.6249	-58.5052	11626	
3428492	San Roque	san roque	Corrientes	Argentina	-28.5739	-58.7095	0	
3428576	San Pedro	san pedro	Buenos Aires	Argentina	-33.6792	-59.6663	47452	
3428577	San Pedro	san pedro	Misiones	Argentina	-26.6218	-54.1090	23736	
3428609	San Miguel del Monte	san miguel del monte	Buenos Aires	Argentina	-35.4392	-58.8074	21794	san m del monte,san miguel de monte
3428644	San Miguel	san miguel	Corrientes	Argentina	-27.9983	-57.5874	7396	
3428708	San Luis del Palmar	san luis del palmar	Corrientes	Argentina	-27.5077	-58.5562	15347	
3428759	San Lorenzo	san lorenzo	Corrientes	Argentina	-28.1344	-58.7668	47626	
3428775	San Justo	san justo	Buenos Aires	Argentina	-34.6811	-58.5638	105274	
3428776	Villa San Justo	villa san justo	Entre Ríos	Argentina	-32.4457	-58.4354	1473	san justo
3428858	San José de Feliciano	san jose de feliciano	Entre Ríos	Argentina	-30.3855	-58.7503	11137	
3428928	San José	san jose	Misiones	Argentina	-27.7692	-55.7803	6452	
3428975	San Javier	san javier	Santa Fe	Argentina	-30.5807	-59.9296	15606	
3428976	San Javier	san javier	Misiones	Argentina	-27.8740	-55.1349	12859	
3428992	San Isidro	san isidro	Buenos Aires	Argentina	-34.4697	-58.5211	45190	
3429016	San Ignacio	san ignacio	Misiones	Argentina	-27.2586	-55.5390	11378	
3429024	San Gustavo	san gustavo	Entre Ríos	Argentina	-30.6898	-59.3988	1307	
3429054	San Francisco de Laishi	san francisco de laishi	Formosa	Argentina	-26.2440	-58.6296	4384	la mision,la mision san francisco de laishi,mision san francisco de laishi
3429157	San Cosme	san cosme	Corrientes	Argentina	-27.3714	-58.5111	4429	
3429160	San Clemente del Tuyú	san clemente del tuyu	Buenos Aires	Argentina	-36.3542	-56.7257	11174	balneario san clemente,balneario san clemente del tuyu
3429171	San Cayetano	san cayetano	Buenos Aires	Argentina	-38.3468	-59.6094	0	
3429210	San Carlos	san carlos	Corrientes	Argentina	-27.7471	-55.8964	3350	
3429228	San Bernardo del Tuyú	san bernardo del tuyu	Buenos Aires	Argentina	-36.6973	-56.6829	6966	
3429244	San Antonio de Padua	san antonio de padua	Buenos Aires	Argentina	-34.6627	-58.6982	37745	
3429248	San Antonio de Areco	san antonio de areco	Buenos Aires	Argentina	-34.2508	-59.4694	22909	san a de areco
3429302	San Antonio	san antonio	Misiones	Argentina	-26.0599	-53.7358	3700	
3429309	San Andrés de Giles	san andres de giles	Buenos Aires	Argentina	-34.4474	-59.4444	13941	san a de giles
3429399	Saladillo	saladillo	Buenos Aires	Argentina	-35.6388	-59.7794	30378	
3429403	Saladas	saladas	Corrientes	Argentina	-28.2550	-58.6239	18349	
3429426	Ruiz de Montoya	ruiz de montoya	Misiones	Argentina	-26.9709	-55.0507	3374	
3429439	Rosario del Tala	rosario del tala	Entre Ríos	Argentina	-32.3007	-59.1393	13807	rosario de tala,rosario tala,tala
3429450	Roque Pérez	roque perez	Buenos Aires	Argentina	-35.4006	-59.3348	12273	r perez
3429560	Riachuelo	riachuelo	Corrientes	Argentina	-27.5819	-58.7450	3668	
3429567	Riacho He-He	riacho he he	Formosa	Argentina	-25.3610	-58.2773	3566	riacho eh eh
3429577	Resistencia	resistencia	Chaco	Argentina	-27.4636	-58.9866	290793	ciudad de resistencia
3429582	Remedios de Escalada de San Martín	remedios de escalada de san martin	Buenos Aires	Argentina	-34.7259	-58.3966	81465	r de escalada,remedios de escalada
3429594	Reconquista	reconquista	Santa Fe	Argentina	-29.1500	-59.6500	90184	
3429602	Rauch	rauch	Buenos Aires	Argentina	-36.7744	-59.0883	14793	
3429610	Ranchos	ranchos	Buenos Aires	Argentina	-35.5160	-58.3188	0	
3429652	Quilmes	quilmes	Buenos Aires	Argentina	-34.7206	-58.2545	262379	
3429710	Puerto Yeruá	puerto yerua	Entre Ríos	Argentina	-31.5333	-58.0150	1541	punta yerua
3429713	Puerto Vilelas	puerto vilelas	Chaco	Argentina	-27.5108	-58.9418	8455	
3429721	Puerto Tirol	puerto tirol	Chaco	Argentina	-27.3738	-59.0893	9767	
3429732	Puerto Rico	puerto rico	Misiones	Argentina	-26.8089	-55.0215	17491	libertador general san martin,porto rico,puerto libertador general san martin,puerto san alberto
3429738	Puerto Piray	puerto piray	Misiones	Argentina	-26.4694	-54.7074	8557	
3429762	Puerto Pinares	puerto pinares	Misiones	Argentina	-26.4273	-54.6830	2714	puerto los pinares
3429764	Puerto Libertad	puerto libertad	Misiones	Argentina	-25.9196	-54.5823	6143	
3429765	Puerto Leoni	puerto leoni	Misiones	Argentina	-26.9876	-55.1657	1294	leoni
3429777	Puerto Iguazú	puerto iguazu	Misiones	Argentina	-25.5991	-54.5735	32038	eva peron,iguassu,iguazu,puerto aguirre
3429778	Puerto Ibicuy	puerto ibicuy	Entre Ríos	Argentina	-33.7531	-59.1776	4477	punta ibicuy
3429786	Puerto Esperanza	puerto esperanza	Misiones	Argentina	-26.0227	-54.6136	15579	esperanza
3429792	Puerto Delicia	puerto delicia	Misiones	Argentina	-26.1872	-54.5917	1217	
3429801	Puerto Bermejo	puerto bermejo	Chaco	Argentina	-26.9274	-58.5092	1832	bermejo
3429820	Pueblo Libertador	pueblo libertador	Corrientes	Argentina	-30.2201	-59.3898	3973	colonia bahia de astrada,colonia beron de astrada
3429843	Pronunciamiento	pronunciamiento	Entre Ríos	Argentina	-32.3448	-58.4427	1301	
3429864	Presidencia Roca	presidencia roca	Chaco	Argentina	-26.1420	-59.5960	4987	presidente roca
3429866	Presidencia de la Plaza	presidencia de la plaza	Chaco	Argentina	-27.0021	-59.8448	12231	presidencia da praca,presidente de la plaza,puerto de la plaza
3429886	Posadas	posadas	Misiones	Argentina	-27.3918	-55.9238	305874	
3429902	Pontevedra	pontevedra	Buenos Aires	Argentina	-34.7495	-58.7016	33515	
3429949	Pirané	pirane	Formosa	Argentina	-25.7327	-59.1099	19124	
3429971	Pinamar	pinamar	Buenos Aires	Argentina	-37.1111	-56.8652	39218	balneario pinamar
3429980	Pilar	pilar	Buenos Aires	Argentina	-34.4587	-58.9140	81120	
3429989	Pila	pila	Buenos Aires	Argentina	-36.0042	-58.1411	3594	
3429996	Piedras Blancas	piedras blancas	Entre Ríos	Argentina	-31.1859	-59.9518	1714	
3430015	Gobernador López	gobernador lopez	Misiones	Argentina	-27.6663	-55.2135	2256	picada gobernador lopez,picada lopez
3430029	Perugorría	perugorria	Corrientes	Argentina	-29.3408	-58.6083	5685	perrugorria,perugurria
3430064	Pedro R. Fernández	pedro r fernandez	Corrientes	Argentina	-28.7511	-58.6549	2058	manuel f mantilla,morro furo mantilla,san diego
3430104	Paso de los Libres	paso de los libres	Corrientes	Argentina	-29.7125	-57.0877	43805	
3430105	Paso de la Patria	paso de la patria	Corrientes	Argentina	-27.3174	-58.5726	5818	
3430178	Panambí	panambi	Misiones	Argentina	-27.7220	-54.9149	5970	puerto panambi
3430180	Pampa del Indio	pampa del indio	Chaco	Argentina	-26.0498	-59.9373	11588	
3430182	Pampa Almirón	pampa almiron	Chaco	Argentina	-26.7004	-59.1233	1747	
3430186	Palo Santo	palo santo	Formosa	Argentina	-25.5646	-59.3378	5324	
3430219	Palmar Grande	palmar grande	Corrientes	Argentina	-27.9413	-57.9010	1672	
3430287	Open Door	open door	Buenos Aires	Argentina	-34.4911	-59.0753	5014	
3430310	Olivos	olivos	Buenos Aires	Argentina	-34.5087	-58.4803	0	
3430340	Oberá	obera	Misiones	Argentina	-27.4868	-55.1199	56528	yerbal viejo
3430383	Nueve de Julio	nueve de julio	Corrientes	Argentina	-28.8408	-58.8302	2671	9 de julio
3430402	Nuestra Señora del Rosario de Caá Catí	nuestra senora del rosario de caa cati	Corrientes	Argentina	-27.7522	-57.6220	7573	caa cati,general paz,nossa senhora do rosario de caa cati
3430409	Norberto de la Riestra	norberto de la riestra	Buenos Aires	Argentina	-35.2733	-59.7756	5206	n de la riestra
3430415	Nogoyá	nogoya	Entre Ríos	Argentina	-32.3937	-59.7895	43195	
3430443	Necochea	necochea	Buenos Aires	Argentina	-38.5545	-58.7396	73557	
3430457	Navarro	navarro	Buenos Aires	Argentina	-35.0059	-59.2783	16649	
3430513	Muñiz	muniz	Buenos Aires	Argentina	-34.5562	-58.7074	26844	
3430545	Morón	moron	Buenos Aires	Argentina	-34.6512	-58.6221	99066	6 de septiembre,seis de septiembre
3430595	Monte Chingolo	monte chingolo	Buenos Aires	Argentina	-34.7296	-58.3542	85060	
3430598	Monte Caseros	monte caseros	Corrientes	Argentina	-30.2518	-57.6354	24671	
3430601	Montecarlo	montecarlo	Misiones	Argentina	-26.5685	-54.7579	22229	puerto montecarlo
3430631	Mojón Grande	mojon grande	Misiones	Argentina	-27.7120	-55.1574	2233	
3430648	Mocoretá	mocoreta	Corrientes	Argentina	-30.6180	-57.9671	6088	
3430668	Miramar	miramar	Buenos Aires	Argentina	-38.2716	-57.8389	34380	
3430697	Merlo	merlo	Buenos Aires	Argentina	-34.6654	-58.7274	268961	
3430708	Mercedes	mercedes	Buenos Aires	Argentina	-34.6507	-59.4314	63284	
3430709	Mercedes	mercedes	Corrientes	Argentina	-29.1842	-58.0752	30649	
3430760	Mburucuyá	mburucuya	Corrientes	Argentina	-28.0453	-58.2283	9012	
3430780	Máximo Paz	maximo paz	Buenos Aires	Argentina	-34.9370	-58.6192	14278	
3430798	Mártires	martires	Misiones	Argentina	-27.4227	-55.3766	1135	
3430835	Haedo	haedo	Buenos Aires	Argentina	-34.6424	-58.5921	37745	m j haedo,mariano j haedo
3430836	Mariano I. Loza	mariano i loza	Corrientes	Argentina	-29.3768	-58.1923	2015	justino solari,solari
3430857	Margarita Belén	margarita belen	Chaco	Argentina	-27.2590	-58.9716	5547	m belen,margarita belem,margarita beten
3430861	Mar del Tuyú	mar del tuyu	Buenos Aires	Argentina	-36.5743	-56.6939	83016	
3430863	Mar del Plata	mar del plata	Buenos Aires	Argentina	-38.0004	-57.5562	593337	mar de plata
3430866	Mar de Ajó	mar de ajo	Buenos Aires	Argentina	-36.7288	-56.6827	25520	balneario mar de ajo
3430868	Marcos Paz	marcos paz	Buenos Aires	Argentina	-34.7823	-58.8378	0	
3430880	Manuel J. Cobo	manuel j cobo	Buenos Aires	Argentina	-35.8746	-57.8973	5515	lezama
3430940	Malabrigo	malabrigo	Santa Fe	Argentina	-29.3483	-59.9693	7026	colonia ella
3430943	Makallé	makalle	Chaco	Argentina	-27.2057	-59.2871	4994	
3430946	Maipú	maipu	Buenos Aires	Argentina	-36.8630	-57.8831	0	
3430957	Magdalena	magdalena	Buenos Aires	Argentina	-35.0800	-57.5137	15338	madalena
3430968	Maciá	macia	Entre Ríos	Argentina	-32.1725	-59.4006	5806	
3430988	Luján	lujan	Buenos Aires	Argentina	-34.5664	-59.1148	97363	
3431005	Lucas González	lucas gonzalez	Entre Ríos	Argentina	-32.3844	-59.5309	4466	l gonzalez
3431057	Los Polvorines	los polvorines	Buenos Aires	Argentina	-34.5032	-58.7060	53354	los palverines,polvorines
3431161	Los Helechos	los helechos	Misiones	Argentina	-27.5570	-55.0760	3616	
3431184	Los Conquistadores	los conquistadores	Entre Ríos	Argentina	-30.5902	-58.4686	1214	
3431188	Los Charrúas	los charruas	Entre Ríos	Argentina	-31.1704	-58.1857	3414	
3431223	Los Amores	los amores	Santa Fe	Argentina	-28.1026	-59.9777	1021	
3431244	Loreto	loreto	Corrientes	Argentina	-27.7684	-57.2753	2856	
3431245	Loreto	loreto	Misiones	Argentina	-27.3318	-55.5250	1201	
3431271	Lomas de Zamora	lomas de zamora	Buenos Aires	Argentina	-34.7574	-58.4028	111897	l de zamora
3431272	Lomas de Vallejos	lomas de vallejos	Corrientes	Argentina	-27.7377	-57.9198	1415	
3431313	Lobos	lobos	Buenos Aires	Argentina	-35.1854	-59.0979	35719	
3431321	Lobería	loberia	Buenos Aires	Argentina	-38.1634	-58.7818	14215	
3431350	Lima	lima	Buenos Aires	Argentina	-34.0447	-59.1962	13871	
3431367	Colonia Libertad	colonia libertad	Corrientes	Argentina	-30.0433	-57.8218	1438	libertad
3431391	Leandro N. Alem	leandro n alem	Misiones	Argentina	-27.6038	-55.3237	27287	l h alem leandro
3431460	La Verde	la verde	Chaco	Argentina	-27.1289	-59.3755	2995	
3431606	Las Toscas	las toscas	Santa Fe	Argentina	-28.3544	-59.2588	11811	las tocas
3431608	Las Toninas	las toninas	Buenos Aires	Argentina	-36.4883	-56.7050	3550	
3431777	Las Garcitas	las garcitas	Chaco	Argentina	-26.6180	-59.8013	4244	colonia las garcitas
3431788	Las Flores	las flores	Buenos Aires	Argentina	-36.0143	-59.0999	25075	
3431916	Larroque	larroque	Entre Ríos	Argentina	-33.0351	-58.9998	6200	larrogue,villa larroque
3432043	La Plata	la plata	Buenos Aires	Argentina	-34.9213	-57.9544	195443	eva peron
3432079	La Paz	la paz	Entre Ríos	Argentina	-30.7418	-59.6452	24716	
3432122	Lapachito	lapachito	Chaco	Argentina	-27.1601	-59.3864	1448	
3432135	Lanús	lanus	Buenos Aires	Argentina	-34.7076	-58.3913	212252	
3432355	La Leonesa	la leonesa	Chaco	Argentina	-27.0375	-58.7050	10067	
3432463	Laguna Naick-Neck	laguna naick neck	Formosa	Argentina	-25.2218	-58.1207	2115	laguna naineck
3432466	Laguna Limpia	laguna limpia	Chaco	Argentina	-26.4955	-59.6812	1594	
3432555	Laferrere	laferrere	Buenos Aires	Argentina	-34.7505	-58.5846	248362	gregorio de laferrere
3432653	La Escondida	la escondida	Chaco	Argentina	-27.1055	-59.4460	3948	desvio la escondida
3432707	La Eduvigis	la eduvigis	Chaco	Argentina	-26.8361	-59.0621	3816	
3432760	La Cruz	la cruz	Corrientes	Argentina	-29.1762	-56.6426	8591	
3432768	La Criolla	la criolla	Entre Ríos	Argentina	-31.2691	-58.1089	1852	
3433291	Juan Pujol	juan pujol	Corrientes	Argentina	-30.4193	-57.8560	1487	
3433349	Jardín América	jardin america	Misiones	Argentina	-27.0435	-55.2270	24905	
3433359	Ituzaingó	ituzaingo	Buenos Aires	Argentina	-34.6604	-58.6662	0	
3433360	Ituzaingó	ituzaingo	Corrientes	Argentina	-27.5850	-56.6871	168419	
3433363	Itatí	itati	Corrientes	Argentina	-27.2691	-58.2425	7902	
3433373	Itá Ibaté	ita ibate	Corrientes	Argentina	-27.4259	-57.3383	4115	italbate,ite ibata
3433424	Isidro Casanova	isidro casanova	Buenos Aires	Argentina	-34.7000	-58.5874	131981	
3433522	Hurlingham	hurlingham	Buenos Aires	Argentina	-34.5904	-58.6290	60000	28 de septiembre
3433545	Hipólito Yrigoyen	hipolito yrigoyen	Misiones	Argentina	-27.0920	-55.2860	1638	
3433564	Herrera	herrera	Entre Ríos	Argentina	-32.4340	-58.6318	1587	villa san miguel
3433567	Herradura	herradura	Formosa	Argentina	-26.4898	-58.3117	2333	colonia herradura
3433575	Herlitzka	herlitzka	Corrientes	Argentina	-27.5661	-58.2593	1166	
3433580	Hasenkamp	hasenkamp	Entre Ríos	Argentina	-31.5121	-59.8354	4413	
3433648	Guaraní	guarani	Misiones	Argentina	-27.5232	-55.1608	4530	pueblo guarani
3433658	Gualeguaychú	gualeguaychu	Entre Ríos	Argentina	-33.0078	-58.5184	78676	
3433663	Gualeguay	gualeguay	Entre Ríos	Argentina	-33.1409	-59.3126	33120	
3433715	Goya	goya	Corrientes	Argentina	-29.1399	-59.2634	70245	
3433743	Gobernador Roca	gobernador roca	Misiones	Argentina	-27.1906	-55.4693	6315	colonia corpus
3433747	Gobernador Mansilla	gobernador mansilla	Entre Ríos	Argentina	-32.5455	-59.3566	2264	mansilla
3433751	Gobernador Juan E. Martínez	gobernador juan e martinez	Corrientes	Argentina	-28.9116	-58.9359	3529	gobernador j f martinez,gobernador martinez,golfo martinez,yatay
3433753	Gobernador Virasora	gobernador virasora	Corrientes	Argentina	-28.0500	-56.0333	28756	gobernador ingeniero valentin virasoro,gobernador virasoro,vuelta del ombu
3433773	General Vedia	general vedia	Chaco	Argentina	-26.9324	-58.6592	3513	general verde
3433779	Ciudad del Libertador General San Martín	ciudad del libertador general san martin	Buenos Aires	Argentina	-34.5779	-58.5386	0	general san martin,san martin
3433781	General Rodríguez	general rodriguez	Buenos Aires	Argentina	-34.6066	-58.9522	0	
3433787	General Pacheco	general pacheco	Buenos Aires	Argentina	-34.4526	-58.6431	43287	
3433796	General Lavalle	general lavalle	Buenos Aires	Argentina	-36.4081	-56.9434	2445	ajo,lavalle
3433799	General Las Heras	general las heras	Buenos Aires	Argentina	-34.9268	-58.9467	0	
3433801	General Juan Madariaga	general juan madariaga	Buenos Aires	Argentina	-37.0020	-57.1358	21461	general j madariaga,general madariaga
3433803	General José de San Martín	general jose de san martin	Chaco	Argentina	-26.5364	-59.3414	31758	colonia zapallar,el zapallar,general san martin,zapallar
3433806	General Guido	general guido	Buenos Aires	Argentina	-36.6417	-57.7921	1647	guido
3433809	General Galarza	general galarza	Entre Ríos	Argentina	-32.7204	-59.3959	4150	galarza
3433813	General Conesa	general conesa	Buenos Aires	Argentina	-36.5209	-57.3249	2190	
3433815	General Campos	general campos	Entre Ríos	Argentina	-31.5234	-58.4058	2982	campos,colonia general campos
3433817	General Belgrano	general belgrano	Buenos Aires	Argentina	-35.7684	-58.4944	19056	
3433820	General Alvear	general alvear	Misiones	Argentina	-27.4261	-55.1692	1431	
3433823	Colonia Alberdi	colonia alberdi	Misiones	Argentina	-27.3600	-55.2313	1065	general alberdi
3433836	Garupá	garupa	Misiones	Argentina	-27.4831	-55.8292	28814	
3433839	Garuhapé	garuhape	Misiones	Argentina	-26.8212	-54.9577	8259	garuape
3433842	Garruchos	garruchos	Corrientes	Argentina	-28.1721	-55.6541	1152	
3433899	Formosa	formosa	Formosa	Argentina	-26.1849	-58.1731	222226	ciudad de formosa
3433901	Fontana	fontana	Chaco	Argentina	-27.4204	-59.0373	26745	
3433919	Florentino Ameghino	florentino ameghino	Misiones	Argentina	-27.6334	-55.0837	1979	
3433923	San Juan Bautista	san juan bautista	Buenos Aires	Argentina	-34.8090	-58.2762	0	f varela,florencio varela
3433944	Felipe Yofré	felipe yofre	Corrientes	Argentina	-29.1034	-58.3412	1947	yofre
3433956	Federal	federal	Entre Ríos	Argentina	-30.9562	-58.7797	16333	villa federal
3433959	Federación	federacion	Entre Ríos	Argentina	-30.9911	-57.9179	13789	federacao
3433975	Ezeiza	ezeiza	Buenos Aires	Argentina	-34.8544	-58.5247	115021	jose maria ezeiza,ministro pistarini
3434084	Estación Apóstoles	estacion apostoles	Misiones	Argentina	-27.9120	-55.8087	2819	
3434095	Esquina	esquina	Corrientes	Argentina	-30.0148	-59.5289	26399	
3434141	Ensenada	ensenada	Buenos Aires	Argentina	-34.8607	-57.9124	63978	
3434154	Empedrado	empedrado	Corrientes	Argentina	-27.9518	-58.8058	0	
3434291	El Soberbio	el soberbio	Misiones	Argentina	-27.2966	-54.1981	19571	
3434509	El Palomar	el palomar	Buenos Aires	Argentina	-34.6177	-58.6015	59031	
3434674	Eldorado	eldorado	Misiones	Argentina	-26.4045	-54.6185	54189	
3434731	El Colorado	el colorado	Formosa	Argentina	-26.3090	-59.3723	12780	
3434932	El Alcázar	el alcazar	Misiones	Argentina	-26.7138	-54.8148	3285	
3434995	Dos de Mayo	dos de mayo	Misiones	Argentina	-27.0200	-54.6846	14544	2 de mayo
3434997	Dos Arroyos	dos arroyos	Misiones	Argentina	-27.6995	-55.2521	3079	
3435010	Don Torcuato	don torcuato	Buenos Aires	Argentina	-34.4946	-58.6273	71356	
3435029	Domselaar	domselaar	Buenos Aires	Argentina	-35.0722	-58.2883	4814	
3435030	Villa Domínguez	villa dominguez	Entre Ríos	Argentina	-31.9863	-58.9616	1925	colonia clara,dominguez
3435038	Dolores	dolores	Buenos Aires	Argentina	-36.3154	-57.6755	30372	
3435103	Curuzú Cuatiá	curuzu cuatia	Corrientes	Argentina	-29.7915	-58.0499	36390	
3435178	Cruz de los Milagros	cruz de los milagros	Corrientes	Argentina	-28.8361	-59.0060	1768	
3435196	Cote Lai	cote lai	Chaco	Argentina	-27.5302	-59.5735	1650	
3435217	Corrientes	corrientes	Corrientes	Argentina	-27.4678	-58.8344	346334	ciudad de corrientes
3435234	Coronel Vidal	coronel vidal	Buenos Aires	Argentina	-37.4465	-57.7294	7575	
3435258	Conscripto Bernardi	conscripto bernardi	Entre Ríos	Argentina	-31.0469	-59.0840	1464	kilometro 101
3435261	Concordia	concordia	Entre Ríos	Argentina	-31.3920	-58.0171	145210	
3435264	Concepción del Uruguay	concepcion del uruguay	Entre Ríos	Argentina	-32.4846	-58.2322	67895	
3435266	Concepción de la Sierra	concepcion de la sierra	Misiones	Argentina	-27.9823	-55.5208	6933	
3435273	Concepción	concepcion	Corrientes	Argentina	-28.3932	-57.8868	4800	
3435280	Comandante Nicanor Otamendi	comandante nicanor otamendi	Buenos Aires	Argentina	-38.1106	-57.8413	6991	dionisia
3435295	Colonias Unidas	colonias unidas	Chaco	Argentina	-26.6983	-59.6303	4093	colonia unidas
3435315	María Magdalena	maria magdalena	Misiones	Argentina	-26.2373	-54.6029	3202	colonia maria magdalena
3435330	Colonia Elisa	colonia elisa	Chaco	Argentina	-26.9317	-59.5188	4570	
3435331	Colonia Elía	colonia elia	Entre Ríos	Argentina	-32.6714	-58.3254	1620	
3435340	Colonia Benítez	colonia benitez	Chaco	Argentina	-27.3303	-58.9458	3584	benitez
3435344	Colonia Aurora	colonia aurora	Misiones	Argentina	-27.4737	-54.5242	8407	
3435352	Colón	colon	Entre Ríos	Argentina	-32.2231	-58.1443	58219	
3435364	Clorinda	clorinda	Formosa	Argentina	-25.2863	-57.7217	15000	
3435399	Ciervo Petiso	ciervo petiso	Chaco	Argentina	-26.5802	-59.6301	1055	ciervo petizo
3435417	Chillar	chillar	Buenos Aires	Argentina	-37.3128	-59.9852	3453	
3435444	Chavarría	chavarria	Corrientes	Argentina	-28.9552	-58.5718	2337	
3435448	Chascomús	chascomus	Buenos Aires	Argentina	-35.5768	-58.0121	39947	
3435453	Charadai	charadai	Chaco	Argentina	-27.6550	-59.8629	2538	charaday
3435486	Chajarí	chajari	Entre Ríos	Argentina	-30.7548	-57.9820	30655	
3435525	Cerro Corá	cerro cora	Misiones	Argentina	-27.5138	-55.6090	1153	colonia cerro cora
3435532	Cerro Azul	cerro azul	Misiones	Argentina	-27.6336	-55.4975	5323	
3435570	Ceibas	ceibas	Entre Ríos	Argentina	-33.4991	-58.8002	1405	
3435605	Castelli	castelli	Buenos Aires	Argentina	-36.0909	-57.8075	7935	
3435607	Castelar	castelar	Buenos Aires	Argentina	-34.6514	-58.6407	107786	
3435611	Caseros	caseros	Buenos Aires	Argentina	-34.6069	-58.5639	0	
3435612	Caseros	caseros	Entre Ríos	Argentina	-32.4650	-58.4774	2109	colonia caseros
3435644	Carmen de Areco	carmen de areco	Buenos Aires	Argentina	-34.3766	-59.8227	15900	c de areco
3435679	Caraguatay	caraguatay	Misiones	Argentina	-26.6059	-54.7809	3287	puerto caraguatay
3435688	Capitán Solari	capitan solari	Chaco	Argentina	-26.8025	-59.5572	2123	
3435690	Capitán Sarmiento	capitan sarmiento	Buenos Aires	Argentina	-34.1713	-59.7915	14887	capitao sarmiento
3435701	Capioví	capiovi	Misiones	Argentina	-26.9294	-55.0577	5860	
3435704	Capilla del Señor	capilla del senor	Buenos Aires	Argentina	-34.2917	-59.1013	11191	capela do senhor,capilla
3435713	Cañuelas	canuelas	Buenos Aires	Argentina	-35.0538	-58.7621	41801	
3435719	Canning	canning	Buenos Aires	Argentina	-34.8640	-58.5024	14323	
3435734	Candelaria	candelaria	Misiones	Argentina	-27.4617	-55.7449	11039	
3435750	Campo Viera	campo viera	Misiones	Argentina	-27.3327	-55.0565	9228	
3435765	Campo Ramón	campo ramon	Misiones	Argentina	-27.4549	-55.0212	10088	
3435789	Campo Grande	campo grande	Misiones	Argentina	-27.2077	-54.9798	9245	
3435810	Campana	campana	Buenos Aires	Argentina	-34.1633	-58.9592	86860	
3435813	Estación Camet	estacion camet	Buenos Aires	Argentina	-37.8888	-57.6056	5241	camet
3435857	Cacharí	cachari	Buenos Aires	Argentina	-36.3803	-59.5022	3903	
3435894	Burzaco	burzaco	Buenos Aires	Argentina	-34.8258	-58.3950	98859	
3435910	Buenos Aires	buenos aires		Argentina	-34.6131	-58.3772	2891082	ciudad autonoma de buenos aires
3435963	Coronel Brandsen	coronel brandsen	Buenos Aires	Argentina	-35.1680	-58.2374	24487	brandsen
3435966	Bovril	bovril	Entre Ríos	Argentina	-31.3436	-59.4465	7977	
3435988	Bonpland	bonpland	Corrientes	Argentina	-29.8171	-57.4297	1063	bompland
3435989	Bonpland	bonpland	Misiones	Argentina	-27.4835	-55.4778	2173	
3436029	Berón de Astrada	beron de astrada	Corrientes	Argentina	-27.5514	-57.5304	0	
3436030	Bernardo de Irigoyen	bernardo de irigoyen	Misiones	Argentina	-26.2554	-53.6468	10889	barracon
3436040	Berisso	berisso	Buenos Aires	Argentina	-34.8715	-57.8833	88470	
3436043	Berazategui	berazategui	Buenos Aires	Argentina	-34.7653	-58.2128	180523	
3436047	Benito Juárez	benito juarez	Buenos Aires	Argentina	-37.6719	-59.8065	15777	juarez
3436061	Bella Vista	bella vista	Buenos Aires	Argentina	-34.5651	-58.6903	79737	b vista,buena vista
3436062	Bella Vista	bella vista	Corrientes	Argentina	-28.5075	-59.0415	0	
3436079	Belén de Escobar	belen de escobar	Buenos Aires	Argentina	-34.3460	-58.7944	0	belem de escobar,belen,escobar
3436099	Basavilbaso	basavilbaso	Entre Ríos	Argentina	-32.3721	-58.8786	10597	
3436100	Basail	basail	Chaco	Argentina	-27.8854	-59.2824	3652	
3436124	Barranqueras	barranqueras	Chaco	Argentina	-27.4813	-58.9393	50823	
3436150	Baradero	baradero	Buenos Aires	Argentina	-33.8120	-59.5047	35389	
3436152	Banfield	banfield	Buenos Aires	Argentina	-34.7456	-58.3937	61072	
3436177	Balcarce	balcarce	Buenos Aires	Argentina	-37.8464	-58.2555	44409	
3436199	Azul	azul	Buenos Aires	Argentina	-36.7780	-59.8585	64884	
3436205	Azara	azara	Misiones	Argentina	-28.0607	-55.6771	4382	
3436221	Ayacucho	ayacucho	Buenos Aires	Argentina	-37.1528	-58.4884	18916	
3436230	Avellaneda	avellaneda	Santa Fe	Argentina	-29.1176	-59.6583	23341	estacion ewald
3436267	Arroyo del Medio	arroyo del medio	Misiones	Argentina	-27.6975	-55.4038	2142	
3436287	Aristóbulo del Valle	aristobulo del valle	Misiones	Argentina	-27.0957	-54.8934	14608	
3436311	Apóstoles	apostoles	Misiones	Argentina	-27.9142	-55.7535	30278	
3436370	Alvear	alvear	Corrientes	Argentina	-29.0969	-56.5504	7917	
3436398	Almafuerte	almafuerte	Misiones	Argentina	-27.5083	-55.4026	1022	
3436433	Aldea San Antonio	aldea san antonio	Entre Ríos	Argentina	-32.6232	-58.7051	1127	san antonio
3436448	Alba Posse	alba posse	Misiones	Argentina	-27.5694	-54.6838	6652	
3436547	Yuty	yuty	Caazapá	Paraguay	-26.6141	-56.2473	4774	
3436585	Ypacarai	ypacarai	Central	Paraguay	-25.4078	-57.2889	9655	ipacarai,ypacaray
3436595	Yhú	yhu	Caaguazú	Paraguay	-25.0578	-55.9227	2092	ihu
3436617	Fulgencio Yegros	fulgencio yegros	Caazapá	Paraguay	-26.4556	-56.4037	1140	yegros
3436642	Ybycuí	ybycui	Paraguarí	Paraguay	-26.0207	-57.0172	4629	ibycuy,ybycul
3436655	Yataity del Norte	yataity del norte	San Pedro	Paraguay	-24.8475	-56.3554	1392	colonia felipe matiauda
3436674	Yaguarón	yaguaron	Paraguarí	Paraguay	-25.5622	-57.2866	7181	yaquaron
3436710	Villeta	villeta	Central	Paraguay	-25.5069	-57.5663	36985	
3436714	Villarrica	villarrica	Guairá	Paraguay	-25.7495	-56.4352	41157	villa rica,villarrica del espiritu santo
3436725	Villa Hayes	villa hayes	Presidente Hayes	Paraguay	-25.0930	-57.5273	57217	new bordeaux,nueva burdeos,remanzo,villa occidental
3436727	Villa Florida	villa florida	Misiones	Paraguay	-26.4107	-57.1210	2305	florida
3436728	Villa Elisa	villa elisa	Central	Paraguay	-25.3676	-57.5927	64099	colonia eliza
3436763	Unión	union	San Pedro	Paraguay	-24.8079	-56.5215	1653	
3436776	Trinidad	trinidad	Itapúa	Paraguay	-27.1310	-55.7058	2837	
3436812	Tobatí	tobati	Cordillera	Paraguay	-25.2611	-57.0833	9952	tobaty
3436927	Sapucaí	sapucai	Paraguarí	Paraguay	-25.6665	-56.9522	1932	sapucay
3436943	Santiago	santiago	Misiones	Paraguay	-27.1431	-56.7680	2144	santiago de las misiones
3436959	Santa Rosa	santa rosa	Misiones	Paraguay	-26.8873	-56.8490	7257	santa rosa de la misiones,santa rosa de lima,santa rosa misiones
3436968	Santa Rita	santa rita	Alto Paraná	Paraguay	-25.7963	-55.0885	11823	
3436977	Santa María	santa maria	Misiones	Paraguay	-26.7837	-56.9433	2095	santa maria de fe
3436987	Santa Elena	santa elena	Cordillera	Paraguay	-25.4140	-56.7976	1137	
3437022	San Pedro del Paraná	san pedro del parana	Itapúa	Paraguay	-26.8339	-56.2069	5722	
3437029	San Patricio	san patricio	Misiones	Paraguay	-26.9763	-56.8269	1525	
3437042	San Miguel	san miguel	Misiones	Paraguay	-26.5360	-57.0393	1210	
3437056	San Lorenzo	san lorenzo	Central	Paraguay	-25.3397	-57.5088	227876	san lorenzo del campo grande
3437059	San Juan Nepomuceno	san juan nepomuceno	Caazapá	Paraguay	-26.1123	-55.9386	7893	
3437062	San Juan del Paraná	san juan del parana	Itapúa	Paraguay	-27.3026	-55.9639	1492	
3437063	San Juan Bautista	san juan bautista	Misiones	Paraguay	-26.6703	-57.1407	16593	
3437074	San José de los Arroyos	san jose de los arroyos	Caaguazú	Paraguay	-25.5331	-56.7323	5117	san jose
3437086	San Joaquín	san joaquin	Caaguazú	Paraguay	-25.0285	-56.0428	1745	
3437107	San Cosme y Damián	san cosme y damian	Itapúa	Paraguay	-27.3192	-56.3322	2223	san cosme
3437120	San Bernardino	san bernardino	Cordillera	Paraguay	-25.3107	-57.2963	4651	
3437127	San Antonio	san antonio	Central	Paraguay	-25.4213	-57.5472	55754	
3437136	San Alberto	san alberto	Alto Paraná	Paraguay	-24.9667	-54.9000	4989	
3437197	Repatriación	repatriacion	Caaguazú	Paraguay	-25.5352	-55.9924	7085	colonia repatriacion
3437215	Quiindy	quiindy	Paraguarí	Paraguay	-25.9761	-57.2335	5137	quyyndy
3437370	Puerto Mayor Otaño	puerto mayor otano	Itapúa	Paraguay	-26.4000	-54.7000	4701	
3437444	Presidente Franco	presidente franco	Alto Paraná	Paraguay	-25.5638	-54.6110	54292	puerto presidente franco
3437495	Piribebuy	piribebuy	Cordillera	Paraguay	-25.4650	-57.0418	10337	
3437499	Pirayú	pirayu	Paraguarí	Paraguay	-25.4841	-57.2361	4000	
3437514	Pirapó	pirapo	Itapúa	Paraguay	-26.8584	-55.5441	1756	puerto pirapo
3437526	Pilar	pilar	Ñeembucú	Paraguay	-26.8587	-58.3064	32810	
3437547	Pedro Juan Caballero	pedro juan caballero	Amambay	Paraguay	-22.5493	-55.7387	75109	
3437600	Paraguarí	paraguari	Paraguarí	Paraguay	-25.6208	-57.1472	10079	
3437637	Obligado	obligado	Itapúa	Paraguay	-27.0555	-55.6273	6350	colonia doctor pastor obligado
3437652	Nueva Italia	nueva italia	Central	Paraguay	-25.6108	-57.4656	2841	colonia nueva italia
3437665	Nemby	nemby	Central	Paraguay	-25.3949	-57.5357	94641	san lorenzo de la frontera
3437681	Natalio	natalio	Itapúa	Paraguay	-26.7570	-55.1378	2252	teniente primero domingo robledo
3437682	Natalicio Talavera	natalicio talavera	Guairá	Paraguay	-25.6538	-56.3093	1809	colonia natalicio talavera,natalico talavera
3437689	Naranjal	naranjal	Alto Paraná	Paraguay	-25.9743	-55.1866	2151	
3437696	Nanawa	nanawa	Presidente Hayes	Paraguay	-25.2793	-57.7031	5587	nanawua
3437744	Mbuyapey	mbuyapey	Paraguarí	Paraguay	-26.2192	-56.7578	2201	
3437748	Mbutuý	mbutuy	Caaguazú	Paraguay	-24.9752	-56.3093	1466	
3437763	Mbocayaty	mbocayaty	Guairá	Paraguay	-25.7194	-56.4218	2296	
3437815	Los Cedrales	los cedrales	Alto Paraná	Paraguay	-25.6567	-54.7227	2754	cedrales
3437842	Limpio	limpio	Central	Paraguay	-25.1661	-57.4856	96143	tapua
3437863	Lambaré	lambare	Central	Paraguay	-25.3468	-57.6065	126377	
3437868	La Colmena	la colmena	Paraguarí	Paraguay	-25.8863	-56.8408	2551	colonia la colmena
3437898	Jesús	jesus	Itapúa	Paraguay	-27.0560	-55.7413	2530	
3437905	Doctor Juan Eulogio Estigarribia	doctor juan eulogio estigarribia	Caaguazú	Paraguay	-25.3718	-55.7046	38894	colonia general alfredo stroessner,j e estigarribia,juan eulogio estigarribia
3437909	Iturbe	iturbe	Guairá	Paraguay	-26.0551	-56.4846	4475	
3437918	Itauguá	itaugua	Central	Paraguay	-25.3926	-57.3542	64997	
3437920	Itakyry	itakyry	Alto Paraná	Paraguay	-24.9840	-55.1493	3038	itaquyry,ytaquyry
3437927	Itapé	itape	Guairá	Paraguay	-25.8517	-56.6138	1641	
3437936	Itacurubí de la Cordillera	itacurubi de la cordillera	Cordillera	Paraguay	-25.4616	-56.8533	3576	itacurubi
3437954	Itá	ita	Central	Paraguay	-25.5005	-57.3672	18459	
3437962	Isla Pucú	isla pucu	Cordillera	Paraguay	-25.3085	-56.8991	1529	
3437982	Independencia	independencia	Guairá	Paraguay	-25.6910	-56.2678	1575	colonia independencia
3437997	Hohenau	hohenau	Itapúa	Paraguay	-27.0731	-55.6425	5306	colonia hohenau
3438043	Guarambaré	guarambare	Central	Paraguay	-25.4910	-57.4557	9065	
3438064	General José Eduvigis Díaz	general jose eduvigis diaz	Ñeembucú	Paraguay	-27.2015	-58.3691	1345	general diaz,jose eduvigis diaz
3438066	General Higinio Morínigo	general higinio morinigo	Caazapá	Paraguay	-25.9500	-55.9167	1399	colonia general morinigo,general morinigo
3438076	General José María Delgado	general jose maria delgado	Itapúa	Paraguay	-27.0905	-56.5247	1544	colonia general delgado,general delgado
3438080	General Artigas	general artigas	Itapúa	Paraguay	-26.9346	-56.2221	4073	bobi,bobi cango,cango
3438106	Fram	fram	Itapúa	Paraguay	-26.9833	-55.8833	3916	
3438115	Fernando de la Mora	fernando de la mora	Central	Paraguay	-25.3386	-57.5217	120167	
3438123	Eusebio Ayala	eusebio ayala	Cordillera	Paraguay	-25.3828	-56.9609	8253	barrero grande
3438735	Encarnación	encarnacion	Itapúa	Paraguay	-27.3318	-55.8666	74983	encarnacao
3438738	Emboscada	emboscada	Cordillera	Paraguay	-25.1241	-57.3481	5911	
3438743	Edelira	edelira	Itapúa	Paraguay	-26.7673	-55.2787	1698	antidia de matiauda
3438753	Doctor Juan Manuel Frutos	doctor juan manuel frutos	Caaguazú	Paraguay	-25.3838	-55.8321	4797	doctor juan m frutos,ex pastoreo,juan m fruto
3438754	Doctor Juan León Mallorquín	doctor juan leon mallorquin	Alto Paraná	Paraguay	-25.4305	-55.2541	7481	caarendy,colonia doctor juan leon mallorquin,colonia j l mallorquin,doctor j leon mallorquin,j leon mallorquin
3438755	Doctor Cecilio Báez	doctor cecilio baez	Caaguazú	Paraguay	-25.0694	-56.2427	1977	cecilio baez
3438819	Coronel Oviedo	coronel oviedo	Caaguazú	Paraguay	-25.4461	-56.4393	51286	ajos
3438822	Coronel Martínez	coronel martinez	Guairá	Paraguay	-25.7590	-56.6160	1359	martinez
3438872	Yguazú	yguazu	Alto Paraná	Paraguay	-25.4610	-55.0049	3363	colonia yguazu
3438977	Minga Porá	minga pora	Alto Paraná	Paraguay	-24.8754	-54.9340	1770	colonia minga pora
3438991	Colonia Mauricio José Troche	colonia mauricio jose troche	Guairá	Paraguay	-25.5667	-56.2833	2368	colonia cosme,colonia mauricio j troche,cosme,mauricio jose troche
3438995	Mariano Roque Alonso	mariano roque alonso	Central	Paraguay	-25.2079	-57.5320	72008	colonia mariano roque alonso,colonia roque alonso
3439032	Colonia General Alfredo Stroessner	colonia general alfredo stroessner	Caaguazú	Paraguay	-25.3639	-55.7069	11558	
3439101	Ciudad del Este	ciudad del este	Alto Paraná	Paraguay	-25.5036	-54.6507	301815	ciudad presidente stroessner,presidente stroessner,puerto presidente stroessner
3439133	Cerrito	cerrito	Ñeembucú	Paraguay	-27.3422	-57.6412	1036	
3439156	Carmen del Paraná	carmen del parana	Itapúa	Paraguay	-27.2223	-56.1524	4196	carmen
3439159	Carlos Antonio López	carlos antonio lopez	Itapúa	Paraguay	-26.3985	-54.7569	1496	colonia carlos antonio lopez
3439163	Carayaó	carayao	Caaguazú	Paraguay	-25.1975	-56.3988	2473	
3439167	Carapeguá	carapegua	Paraguarí	Paraguay	-25.7634	-57.2468	5784	
3439175	Caraguatay	caraguatay	Cordillera	Paraguay	-25.2384	-56.8269	1637	
3439184	Capitán Miranda	capitan miranda	Itapúa	Paraguay	-27.2195	-55.7984	2498	colonia capitan miranda
3439208	Capiibary	capiibary	San Pedro	Paraguay	-24.7319	-56.0205	3537	
3439214	Capiatá	capiata	Central	Paraguay	-25.3552	-57.4455	198553	capista
3439297	Caazapá	caazapa	Caazapá	Paraguay	-26.1966	-56.3679	23996	
3439304	Caapucú	caapucu	Paraguarí	Paraguay	-26.2352	-57.1821	2284	
3439317	Caaguazú	caaguazu	Caaguazú	Paraguay	-25.4710	-56.0160	54808	
3439320	Caacupé	caacupe	Cordillera	Paraguay	-25.3858	-57.1422	56864	
3439325	Buena Vista	buena vista	Caazapá	Paraguay	-26.1870	-56.0833	1580	
3439348	Benjamín Aceval	benjamin aceval	Presidente Hayes	Paraguay	-24.9974	-57.5524	7751	colonia aceval,colonia benjamin aceval
3439352	Bella Vista	bella vista	Itapúa	Paraguay	-27.0491	-55.5717	2334	bella vista de alto parana,colonia bella vista
3439378	Ayolas	ayolas	Misiones	Paraguay	-27.3842	-56.8395	12061	juan de ayolas
3439386	Atyrá	atyra	Cordillera	Paraguay	-25.2794	-57.1729	4768	
3439389	Asunción	asuncion		Paraguay	-25.2865	-57.6470	1482200	assuncao,nuestra senora santa maria de la asuncion
3439395	Arroyos y Esteros	arroyos y esteros	Cordillera	Paraguay	-25.0551	-57.0973	2455	
3439402	Tomás Romero Pereira	tomas romero pereira	Itapúa	Paraguay	-26.5312	-55.2605	5533	arquitecto tomas romero pereira
3439403	Areguá	aregua	Central	Paraguay	-25.3124	-57.3850	11222	
3439439	Altos	altos	Cordillera	Paraguay	-25.2626	-57.2544	4763	
3439482	Acahay	acahay	Paraguarí	Paraguay	-25.9141	-57.1133	3205	acahai
3439483	Abaí	abai	Caazapá	Paraguay	-26.0385	-55.9468	3024	abay
3439494	Zapucay	zapucay	Tacuarembó	Uruguay	-31.8000	-55.3333	0	
3439497	Zapicán	zapican	Lavalleja	Uruguay	-33.5228	-54.9422	553	
3439501	Zapará	zapara	Tacuarembó	Uruguay	-31.6938	-56.0382	0	
3439513	Zanja Honda	zanja honda	Soriano	Uruguay	-33.7944	-57.5511	0	
3439514	Zanja Honda	zanja honda	Rivera	Uruguay	-31.8167	-54.6667	0	
3439515	Zanja Honda	zanja honda	Rivera	Uruguay	-31.2167	-55.6667	0	
3439525	Young	young	Río Negro	Uruguay	-32.6984	-57.6269	16756	
3439555	Yacot	yacot	Artigas	Uruguay	-30.2500	-56.8500	0	
3439565	Wenceslao Silveira	wenceslao silveira	Montevideo	Uruguay	-32.5167	-54.5833	0	
3439566	Vuelta del Palmar	vuelta del palmar	Rocha	Uruguay	-34.1979	-53.7867	0	
3439583	Villa Viñoles	villa vinoles	Cerro Largo	Uruguay	-32.2000	-54.0667	0	vinolles
3439584	Villa Vieja	villa vieja	Florida	Uruguay	-34.0584	-56.3673	0	
3439585	Villa Serrana	villa serrana	Lavalleja	Uruguay	-34.3184	-54.9836	0	
3439590	Villa Sara	villa sara	Treinta y Tres	Uruguay	-33.2534	-54.4195	1199	
3439591	Villa Passano	villa passano	Treinta y Tres	Uruguay	-33.2907	-53.9008	0	picada de passano
3439592	Villa Nueva	villa nueva	Canelones	Uruguay	-34.6000	-56.1333	0	
3439593	Villa Muñoz	villa munoz	Montevideo	Uruguay	-34.8833	-56.1833	0	
3439594	Villa Española	villa espanola	Montevideo	Uruguay	-34.8833	-56.1500	0	
3439595	Villa Elisa	villa elisa	Río Negro	Uruguay	-32.3333	-57.0500	0	
3439596	Villa Dolores	villa dolores	Montevideo	Uruguay	-34.9000	-56.1500	0	
3439597	Villa del Cerro	villa del cerro	Montevideo	Uruguay	-34.8944	-56.2529	0	
3439598	Villa del Carmen	villa del carmen	Durazno	Uruguay	-33.2394	-56.0094	2703	carmen,carmen del durazno,pueblo de nuestra senora del carmen,pueblo del carmen
3439599	Villa Alejandrina	villa alejandrina	Soriano	Uruguay	-33.7667	-58.3500	0	alejandrina,villa alesandrina
3439608	Victoria	victoria	Montevideo	Uruguay	-34.8595	-56.2391	0	pueblo victoria
3439619	Vichadero	vichadero	Rivera	Uruguay	-31.7779	-54.6918	3698	poblado vichadero,vicheadero
3439622	Vergara	vergara	Treinta y Tres	Uruguay	-32.9442	-53.9381	3810	
3439627	Verdún	verdun	Durazno	Uruguay	-32.6667	-55.4500	0	
3439638	Cerros de Vera	cerros de vera	Salto	Uruguay	-31.5992	-56.8106	0	vera,veras
3439652	Velázquez	velazquez	Rocha	Uruguay	-34.0363	-54.2805	1022	pueblo velazquez,velasquez
3439655	Vejigas	vejigas	Lavalleja	Uruguay	-34.2833	-55.2333	0	
3439659	25 de Mayo	25 de mayo	Florida	Uruguay	-34.1892	-56.3394	1852	isla mala
3439661	25 de Agosto	25 de agosto	Florida	Uruguay	-34.4117	-56.4022	1849	
3439671	Barra de Valizas	barra de valizas	Rocha	Uruguay	-34.3361	-53.7958	330	balizas,valizas
3439681	Valentines	valentines	Treinta y Tres	Uruguay	-33.2589	-55.1047	178	
3439689	Valentín Grande	valentin grande	Salto	Uruguay	-31.2735	-57.1568	0	poblacion valentin,valentin
3439696	Colonia Valdense	colonia valdense	Colonia	Uruguay	-34.3396	-57.2625	3235	piamontesa,valdense
3439706	Uruguay	uruguay	Cerro Largo	Uruguay	-32.4833	-53.5167	0	
3439708	Unión	union	Montevideo	Uruguay	-34.8706	-56.1336	0	
3439725	Tupambaé	tupambae	Cerro Largo	Uruguay	-32.8333	-54.7667	1122	
3439740	Tropezón	tropezon	San José	Uruguay	-34.4000	-56.5333	0	
3439748	Trinidad	trinidad	Flores	Uruguay	-33.5165	-56.8996	22897	porongos,trindade,villa de la santisima trinidad,villa de la trinidad,villa de porongos,villa de trinidad
3439754	Tres Islas	tres islas	Montevideo	Uruguay	-32.5167	-54.6833	0	
3439756	Tres Esquinas	tres esquinas	Colonia	Uruguay	-34.1223	-57.3718	0	
3439767	Tres Cerros	tres cerros	Rivera	Uruguay	-31.3667	-55.6667	0	
3439768	Tres Cerros	tres cerros	Artigas	Uruguay	-30.9500	-56.6500	0	
3439772	Tres Bocas	tres bocas	Río Negro	Uruguay	-33.7333	-57.8333	0	
3439773	Tres Bocas	tres bocas	Paysandú	Uruguay	-31.8833	-57.4833	0	
3439778	Tres Árboles	tres arboles	Río Negro	Uruguay	-32.4000	-56.7167	0	
3439781	Treinta y Tres	treinta y tres	Treinta y Tres	Uruguay	-33.2310	-54.3858	25890	villa de treinta y tres
3439787	Tranqueras	tranqueras	Rivera	Uruguay	-31.2000	-55.7500	7235	paso tranqueras
3439788	Tranqueras	tranqueras	Rivera	Uruguay	-31.1667	-55.7500	0	
3439803	Totoral del Sauce	totoral del sauce	Canelones	Uruguay	-34.6609	-55.9933	0	totoral
3439817	Toro Negro	toro negro	Salto	Uruguay	-31.3500	-56.6333	0	ceferino
3439827	Topador	topador	Artigas	Uruguay	-30.2977	-56.8205	124	el topador
3439829	Tomás Paz	tomas paz	Paysandú	Uruguay	-31.6328	-57.6963	0	
3439831	Tomás Gomensoro	tomas gomensoro	Artigas	Uruguay	-30.4287	-57.4361	2872	
3439838	Toledo	toledo	Canelones	Uruguay	-34.7381	-56.0947	4397	
3439839	Toledo	toledo	Montevideo	Uruguay	-32.5310	-54.5310	0	
3439840	Toledo	toledo	Cerro Largo	Uruguay	-32.5000	-54.0167	0	
3439883	Tiatucurá	tiatucura	Paysandú	Uruguay	-32.3441	-56.5439	0	tiatocura,villa maria
3439889	Termas del Arapey	termas del arapey	Salto	Uruguay	-30.9475	-57.5209	184	arapey
3439897	Tarumán	taruman	Artigas	Uruguay	-30.4736	-56.6677	0	
3439902	Tarariras	tarariras	Colonia	Uruguay	-34.2655	-57.6187	6632	j suarez,joaquin suarez,suarez
3439904	Estación Tapia	estacion tapia	Canelones	Uruguay	-34.5677	-55.7511	213	tapia
3439925	Tambores	tambores	Tacuarembó	Uruguay	-31.8774	-56.2444	1561	
3439928	Tamanduá	tamandua	Artigas	Uruguay	-30.4643	-56.5070	0	puntas tamandua
3440021	Tala	tala	Canelones	Uruguay	-34.3435	-55.7638	4949	
3440034	Tacuarembó	tacuarembo	Tacuarembó	Uruguay	-31.7188	-55.9793	60586	san fructuoso,villa de san fructuoso,villa de tacuarembo
3440045	Soto	soto	Paysandú	Uruguay	-31.9753	-57.5549	0	
3440046	Soto	soto	Cerro Largo	Uruguay	-31.9833	-54.1667	0	
3440047	Soto	soto	Salto	Uruguay	-31.0333	-56.6000	0	
3440055	Villa Soriano	villa soriano	Soriano	Uruguay	-33.3981	-58.3218	1124	santo domingo de soriano,soriano,villa de soriano
3440063	Solís de Mataojo	solis de mataojo	Lavalleja	Uruguay	-34.5995	-55.4681	2825	solis,solis grande
3440068	Solís	solis	Lavalleja	Uruguay	-34.3333	-55.4500	0	
3440076	Soca	soca	Canelones	Uruguay	-34.6843	-55.7020	1742	doctor francisco soca,doctor soca,francisco soca,mosquitos
3440087	Sierra de Lunarejo	sierra de lunarejo	Rivera	Uruguay	-31.2333	-55.8833	0	
3440092	Pueblo Sequeira	pueblo sequeira	Artigas	Uruguay	-30.9892	-56.8704	1149	sequeira
3440099	Scavino	scavino	San José	Uruguay	-34.3693	-57.0483	0	pueblo scavino
3440102	Sayago	sayago	Montevideo	Uruguay	-34.8333	-56.2333	0	savago
3440114	Sauzal	sauzal	Rivera	Uruguay	-30.9333	-55.5500	0	
3440115	Sauce Solo de Río Negro	sauce solo de rio negro	Tacuarembó	Uruguay	-32.1000	-54.8667	0	poblado rio negro,rio negro,sauce solo
3440135	Saucedo	saucedo	Salto	Uruguay	-31.1076	-57.5293	0	
3440138	Sauce del Queguay	sauce del queguay	Paysandú	Uruguay	-32.0916	-57.6117	0	sauce de queguay,sauce queguay
3440145	Sauce del Yi	sauce del yi	Florida	Uruguay	-33.4667	-55.6319	0	
3440379	Sauce	sauce	Canelones	Uruguay	-34.6519	-56.0643	5910	
3440380	Sauce	sauce	Durazno	Uruguay	-33.2000	-56.7833	0	sauce del yi
3440381	Sauce	sauce	Salto	Uruguay	-31.5167	-57.5833	0	sauce chico de laureles
3440394	Sarandí Grande	sarandi grande	Florida	Uruguay	-33.7333	-56.3333	6130	sarandi,villa sarandi
3440397	Sarandí de Navarro	sarandi de navarro	Río Negro	Uruguay	-32.5436	-56.8658	0	sarandi
3440400	Sarandí del Yi	sarandi del yi	Durazno	Uruguay	-33.3500	-55.6333	7176	
3440411	Sarandí de Gutiérrez	sarandi de gutierrez	Lavalleja	Uruguay	-33.5333	-54.6000	0	
3440413	Sarandí de Cuaró	sarandi de cuaro	Artigas	Uruguay	-30.8742	-56.6598	0	
3440414	Sarandí de Cebollatí	sarandi de cebollati	Lavalleja	Uruguay	-33.7167	-54.5333	0	
3440417	Sarandí de Aceguá	sarandi de acegua	Cerro Largo	Uruguay	-32.0167	-54.2000	0	
3440530	Sarandí	sarandi	Colonia	Uruguay	-33.9500	-57.9000	0	
3440531	Sarandí	sarandi	Cerro Largo	Uruguay	-32.4833	-53.7167	0	sarandi de barcelo
3440532	Sarandí del Arapey	sarandi del arapey	Salto	Uruguay	-30.9875	-56.2154	0	sarandi
3440541	Santiago Vázquez	santiago vazquez	Montevideo	Uruguay	-34.7903	-56.3500	1468	santiago
3440549	Santa Teresa	santa teresa	Colonia	Uruguay	-34.4333	-57.7167	2657	
3440554	Santa Rosa	santa rosa	Canelones	Uruguay	-34.4982	-56.0380	3727	
3440569	Santa Lucía del Este	santa lucia del este	Canelones	Uruguay	-34.7893	-55.5365	0	balneario santa lucia,santa lucia
3440571	Santa Lucía	santa lucia	Canelones	Uruguay	-34.4533	-56.3906	16438	san juan bautista
3440572	Santa Fernandina	santa fernandina	Rivera	Uruguay	-31.5500	-55.5500	0	santa ernestina
3440577	Santa Clara de Olimar	santa clara de olimar	Treinta y Tres	Uruguay	-32.9225	-54.9445	2341	olimar santa clara,pueblo olimar,santa clara,santa clara del olimar
3440580	Santa Catalina	santa catalina	Soriano	Uruguay	-33.7910	-57.4882	1067	
3440581	Santa Bernardina	santa bernardina	Durazno	Uruguay	-33.3536	-56.5250	1094	bernardina
3440584	Santa Ana	santa ana	Canelones	Uruguay	-34.7870	-55.4678	0	balneario santa ana
3440589	San Servando	san servando	Cerro Largo	Uruguay	-32.6333	-53.3000	0	
3440596	San Ramón	san ramon	Canelones	Uruguay	-34.2916	-55.9557	7133	
3440597	San Rafael	san rafael	Maldonado	Uruguay	-34.9297	-54.8981	0	
3440604	San Pedro	san pedro	Colonia	Uruguay	-34.2937	-57.8285	0	
3440616	San Martín	san martin	Soriano	Uruguay	-33.7500	-57.6167	0	
3440617	San Luis al Medio	san luis al medio	Rocha	Uruguay	-33.6035	-53.7166	0	costa de san luis,olivera,paso de san luis,san luis
3440622	San Luis	san luis	Canelones	Uruguay	-34.7686	-55.5907	0	balneario san luis
3440626	San Luis	san luis	Rivera	Uruguay	-31.5667	-54.5500	0	
3440627	San Luis	san luis	Salto	Uruguay	-30.9167	-56.3000	0	
3440637	San Juan	san juan	Colonia	Uruguay	-33.9333	-57.4667	0	puntas de san juan
3440639	San José de Mayo	san jose de mayo	San José	Uruguay	-34.3390	-56.7134	35883	ciudad de san jose,san jose
3440640	San José de las Cañas	san jose de las canas	Durazno	Uruguay	-32.8333	-55.4833	0	san jose de canas
3440652	San Jorge	san jorge	Durazno	Uruguay	-32.8424	-55.8962	0	cerro san jorge,sauce de san jorge
3440653	San Javier	san javier	Río Negro	Uruguay	-32.6652	-58.1332	1781	colonia san javier
3440654	San Jacinto	san jacinto	Canelones	Uruguay	-34.5446	-55.8715	3954	
3440656	San Gregorio de Polanco	san gregorio de polanco	Tacuarembó	Uruguay	-32.6167	-55.8333	3415	san gregorio
3440666	San Gregorio	san gregorio	San José	Uruguay	-33.9382	-56.7525	0	costa de san gregorio
3440674	San Gabriel	san gabriel	Florida	Uruguay	-34.0388	-55.8868	0	
3440684	San Félix	san felix	Paysandú	Uruguay	-32.3463	-58.1009	1718	
3440685	San Dios	san dios	Soriano	Uruguay	-33.8667	-57.5167	0	
3440686	San Díos	san dios	Soriano	Uruguay	-33.1009	-57.7574	0	
3440688	Sánchez Grande	sanchez grande	Río Negro	Uruguay	-32.8333	-57.7167	0	pueblo sanchez
3440692	Sánchez	sanchez	Río Negro	Uruguay	-32.8138	-57.7550	0	pueblo sanchez,pueblo sanchez grande,pueblo sauce,sanchez chico,sanchez grande
3440696	San Carlos	san carlos	Maldonado	Uruguay	-34.7912	-54.9182	27471	villa de san carlos
3440698	San Bautista	san bautista	Canelones	Uruguay	-34.4402	-55.9586	1905	
3440705	San Antonio	san antonio	Canelones	Uruguay	-34.4513	-56.0804	1453	
3440706	San Antonio	san antonio	Salto	Uruguay	-31.3513	-57.7590	0	
3440714	Salto	salto	Salto	Uruguay	-31.3881	-57.9598	114084	ciudad del salto,salta
3440722	Salinas	salinas	Canelones	Uruguay	-34.7773	-55.8395	8626	balneario de pando,balneario salinas
3440726	Salamanca	salamanca	Maldonado	Uruguay	-34.1667	-54.6667	0	
3440731	Saca Chispas	saca chispas	Soriano	Uruguay	-33.1667	-57.5833	0	
3440732	Saca Chispas	saca chispas	Paysandú	Uruguay	-31.8667	-57.2833	0	
3440747	Rosario	rosario	Colonia	Uruguay	-34.3167	-57.3500	10085	villa del rosario
3440756	Rolón	rolon	Durazno	Uruguay	-33.1167	-55.9833	0	
3440757	Rolón	rolon	Río Negro	Uruguay	-32.6373	-56.8908	0	puntas de rolon
3440758	Roja	roja	Durazno	Uruguay	-33.2167	-56.6833	0	
3440762	Rodríguez	rodriguez	San José	Uruguay	-34.3810	-56.5380	2604	concordia
3440777	Rocha	rocha	Rocha	Uruguay	-34.4800	-54.3306	26784	ciudad de rocha
3440781	Rivera	rivera	Rivera	Uruguay	-30.9053	-55.5508	84775	villa de rivera
3440785	Risso	risso	Soriano	Uruguay	-33.6217	-57.5727	0	
3440791	Río Branco	rio branco	Cerro Largo	Uruguay	-32.5980	-53.3858	14604	artigas,la cuchilla
3440792	Rincón de Yaguarí	rincon de yaguari	Tacuarembó	Uruguay	-31.8167	-55.1833	0	
3440793	Rincón de Vidal	rincon de vidal	Canelones	Uruguay	-34.3833	-56.3833	0	
3440794	Rincón de Velázquez	rincon de velazquez	Canelones	Uruguay	-34.4000	-56.3333	0	
3440795	Rincón de Valentín	rincon de valentin	Salto	Uruguay	-31.2807	-57.2018	0	rincon de valentines
3440796	Rincón de Py	rincon de py	Cerro Largo	Uruguay	-32.5000	-54.4167	0	
3440797	Rincón de Pacheco	rincon de pacheco	Artigas	Uruguay	-30.7054	-56.1626	0	
3440798	Rincón de Moraes	rincon de moraes	Rivera	Uruguay	-31.3000	-55.8667	0	
3440800	Rincón del Pino	rincon del pino	San José	Uruguay	-34.5033	-56.8348	0	
3440801	Rincón de los Olivera	rincon de los olivera	Rocha	Uruguay	-34.3030	-53.8479	0	rincon de los oliveras
3440802	Rincón de los Negros	rincon de los negros	Río Negro	Uruguay	-32.7167	-57.4667	0	
3440803	Rincón del Cololó	rincon del cololo	Soriano	Uruguay	-33.0833	-57.4333	0	
3440805	Rincón del Bonete	rincon del bonete	Durazno	Uruguay	-32.8331	-56.4255	0	
3440806	Rincón de la Aldea	rincon de la aldea	Tacuarembó	Uruguay	-31.7500	-56.0667	0	poblado rincon de la aldea,rincon aldea
3440807	Rincón de Gutiérrez	rincon de gutierrez	Treinta y Tres	Uruguay	-33.2000	-54.7500	0	
3440808	Rincón de Cuadra	rincon de cuadra	Durazno	Uruguay	-33.3833	-56.4167	0	cuchilla de cuadra,pantanosa de cuadra
3440809	Rincón de Coronel	rincon de coronel	Cerro Largo	Uruguay	-32.7000	-53.9667	0	
3440822	Rincón	rincon	Treinta y Tres	Uruguay	-32.7833	-53.8333	0	
3440823	Riffó	riffo	Canelones	Uruguay	-34.5333	-56.3000	0	
3440830	Riachuelo	riachuelo	Colonia	Uruguay	-34.4323	-57.7105	0	
3440831	Reynold	reynold	Durazno	Uruguay	-33.0667	-55.8500	0	
3440844	Reducto	reducto	Montevideo	Uruguay	-34.8833	-56.1833	0	
3440855	Reboledo	reboledo	Florida	Uruguay	-33.9911	-55.6474	0	
3440857	Real de San Carlos	real de san carlos	Colonia	Uruguay	-34.4333	-57.8833	0	real san carlos
3440864	Rancherío Tejera	rancherio tejera	Durazno	Uruguay	-33.3333	-56.4667	0	
3440866	Ramos	ramos	Salto	Uruguay	-31.2833	-56.4333	0	la reforma
3440867	Ramón Trigo	ramon trigo	Cerro Largo	Uruguay	-32.3486	-54.6373	0	trigo
3440868	Ramón Saravia	ramon saravia	Lavalleja	Uruguay	-33.0167	-55.0500	0	
3440878	Raigón	raigon	San José	Uruguay	-34.3402	-56.6630	738	
3440879	Rafael Perazza	rafael perazza	San José	Uruguay	-34.5234	-56.7971	1274	
3440880	Radial Conchillas	radial conchillas	Colonia	Uruguay	-34.1213	-58.0079	0	
3440892	Quintana	quintana	Salto	Uruguay	-31.3484	-56.3946	0	
3440898	Quiebra Yugos	quiebra yugos	Tacuarembó	Uruguay	-31.6667	-56.1667	0	
3440924	Quebracho	quebracho	Cerro Largo	Uruguay	-32.6833	-54.6333	0	
3440925	Quebracho	quebracho	Paysandú	Uruguay	-31.9353	-57.9014	2853	
3440927	Puntas Duraznito	puntas duraznito	Soriano	Uruguay	-33.6500	-57.5333	0	duraznito
3440929	Puntas de Maciel	puntas de maciel	Florida	Uruguay	-33.6223	-56.3630	0	
3440930	Puntas del Tala	puntas del tala	Soriano	Uruguay	-33.3833	-57.5500	0	
3440931	Puntas del Sauce	puntas del sauce	Flores	Uruguay	-33.8215	-57.0195	0	
3440932	Puntas del Parao	puntas del parao	Cerro Largo	Uruguay	-32.7251	-54.3787	0	
3440934	Puntas de Corrales	puntas de corrales	Rivera	Uruguay	-31.3167	-55.2000	0	
3440935	Puntas de Cañas	puntas de canas	Salto	Uruguay	-31.6333	-56.9167	0	
3440936	Puntas de Cañada Grande	puntas de canada grande	San José	Uruguay	-34.4079	-56.7392	0	
3440937	Puntas del Buricayupí	puntas del buricayupi	Paysandú	Uruguay	-31.8628	-57.3429	0	buricayupi,puntas de buricayupi,sauce buricayupi
3440939	Punta del Este	punta del este	Maldonado	Uruguay	-34.9475	-54.9338	9277	
3440942	Punta Carretas	punta carretas	Montevideo	Uruguay	-34.9228	-56.1597	0	
3440947	Puerto Platero	puerto platero	Colonia	Uruguay	-34.4366	-57.6403	0	platero
3440948	Puerto Amaro	puerto amaro	Cerro Largo	Uruguay	-32.7500	-53.4833	0	amaro
3440951	Dieciocho de Julio	18 de julio	San José	Uruguay	-34.4424	-56.4430	0	pueblo nuevo
3440952	Pueblo Ferrocarril	pueblo ferrocarril	Montevideo	Uruguay	-34.8000	-56.2167	0	ferro carril
3440953	Pueblo del Sauce	pueblo del sauce	Lavalleja	Uruguay	-33.6833	-54.6500	0	poblado del sauce,sauce
3440954	Pueblo de la Arena	pueblo de la arena	Durazno	Uruguay	-33.0333	-57.0000	0	
3440955	Pueblo de Barro	pueblo de barro	Tacuarembó	Uruguay	-32.0500	-55.3833	0	pueblo del barro
3440956	Pueblo de Arriba	pueblo de arriba	Tacuarembó	Uruguay	-31.7500	-55.4667	0	
3440957	Pueblo Cuchilla	pueblo cuchilla	Paysandú	Uruguay	-32.0833	-56.8667	0	
3440958	Conciliación	conciliacion	Montevideo	Uruguay	-34.8333	-56.2333	0	pueblo conciliacion
3440959	Pueblo Centenario	pueblo centenario	Durazno	Uruguay	-32.8667	-56.4667	1136	
3440963	Progreso	progreso	Canelones	Uruguay	-34.6674	-56.2176	16244	ingeniero eduardo garcia de zuniga
3440984	Porvenir	porvenir	Paysandú	Uruguay	-32.3927	-57.9696	1159	
3440985	Estación Porvenir	estacion porvenir	Paysandú	Uruguay	-32.3708	-57.8537	1055	porvenir
3441000	Polanco Sur	polanco sur	Lavalleja	Uruguay	-33.8983	-55.1673	0	
3441003	Polanco del Yi	polanco del yi	Florida	Uruguay	-33.4869	-56.1564	0	paso polanco del yi
3441004	Polanco de Ibargoyen	polanco de ibargoyen	Lavalleja	Uruguay	-33.9333	-55.2667	0	
3441009	Polanco Norte	polanco norte	Lavalleja	Uruguay	-33.8752	-55.1217	0	polanco
3441011	Pocitos	pocitos	Montevideo	Uruguay	-34.9097	-56.1522	0	
3441012	Poblado Zapucay	poblado zapucay	Rivera	Uruguay	-31.7167	-55.3333	0	minas de zapucay,zapucay
3441013	Poblado Zambullón	poblado zambullon	Tacuarembó	Uruguay	-32.0333	-55.7833	0	zambullon
3441014	Poblado Varese	poblado varese	Salto	Uruguay	-31.3000	-57.1500	0	varese
3441015	Poblado Sosa	poblado sosa	Salto	Uruguay	-31.2333	-57.1167	0	carqueja,sosa
3441016	Poblado Segarra	poblado segarra	Rivera	Uruguay	-31.5000	-55.1667	0	segarra
3441017	Sauce de Tranqueras	sauce de tranqueras	Tacuarembó	Uruguay	-31.8515	-55.9254	0	poblado sause de tranqueras,sauce tranqueras
3441018	Poblado Sauce de Batoví	poblado sauce de batovi	Tacuarembó	Uruguay	-31.9167	-56.0167	0	sauce batovi
3441019	Poblado San Ramón	poblado san ramon	Tacuarembó	Uruguay	-31.9667	-55.0500	0	san ramon
3441020	Poblado San Benito	poblado san benito	Tacuarembó	Uruguay	-32.4667	-56.1667	0	san benito
3441021	Poblado Rolón	poblado rolon	Tacuarembó	Uruguay	-32.3333	-55.9667	0	rolon
3441022	Poblado Rivera Chico	poblado rivera chico	Tacuarembó	Uruguay	-32.0333	-55.6667	0	rivera chico
3441023	Poblado Rincón de los Muchadas	poblado rincon de los muchadas	Tacuarembó	Uruguay	-32.2167	-56.0167	0	rincon de los machado
3441024	Poblado Rincón de la Laguna	poblado rincon de la laguna	Paysandú	Uruguay	-32.0000	-55.4833	0	rincon de la laguna
3441025	Poblado Rincón de la Bolsa	poblado rincon de la bolsa	Tacuarembó	Uruguay	-31.8167	-55.9167	0	rincon de la bolsa
3441026	Poblado Rincón de Giloca	poblado rincon de giloca	Tacuarembó	Uruguay	-31.8333	-55.7667	0	rincon de giloca
3441027	Poblado Paso Hondo	poblado paso hondo	Tacuarembó	Uruguay	-32.3333	-55.8833	0	paso hondo,paso hondo del arroyo malo
3441028	Poblado Montevideo Chico	poblado montevideo chico	Tacuarembó	Uruguay	-32.2167	-55.6000	0	montevideo chico
3441029	Martinote	martinote	Tacuarembó	Uruguay	-31.8765	-55.9768	0	poblado martinote
3441030	Poblado los Silveira	poblado los silveira	Tacuarembó	Uruguay	-32.2667	-54.9167	0	los silveyra
3441031	Poblado Los Rodríguez	poblado los rodriguez	Paysandú	Uruguay	-31.7667	-56.2500	0	los rodriguez
3441032	Poblado Los Laureles	poblado los laureles	Tacuarembó	Uruguay	-32.5000	-56.0333	0	laureles,paso de laureles
3441033	Poblado Los Grozos	poblado los grozos	Tacuarembó	Uruguay	-31.8500	-56.0000	0	los grozos
3441034	Poblado Los Gómez	poblado los gomez	Tacuarembó	Uruguay	-32.1833	-55.0333	0	los gomez
3441035	Poblado Los García	poblado los garcia	Tacuarembó	Uruguay	-32.1500	-54.9500	0	los garcia
3441036	Poblado Los Coitinhos	poblado los coitinhos	Tacuarembó	Uruguay	-31.8333	-55.9833	0	los coitinhos
3441037	Poblado la Villa	poblado la villa	Rivera	Uruguay	-31.3667	-55.0833	0	vila
3441038	Poblado Lavalleja	poblado lavalleja	Tacuarembó	Uruguay	-31.8167	-55.9667	0	lavalleja
3441039	Poblado Laureles	poblado laureles	Tacuarembó	Uruguay	-31.3833	-55.8667	0	laureles
3441040	Poblado Laura	poblado laura	Tacuarembó	Uruguay	-32.1500	-54.8833	0	laura
3441041	Poblado Las Chircas	poblado las chircas	Tacuarembó	Uruguay	-32.3833	-55.0667	0	las chircas
3441042	Poblado Las Arenas	poblado las arenas	Tacuarembó	Uruguay	-32.0167	-55.0667	0	las arenas
3441043	Poblado La Morcona	poblado la morcona	Tacuarembó	Uruguay	-32.1833	-56.0667	0	la morcona
3441044	Poblado Lambari	poblado lambari	Tacuarembó	Uruguay	-31.5167	-55.9667	0	lambare
3441045	Poblado La Humedad	poblado la humedad	Tacuarembó	Uruguay	-32.0500	-54.8667	0	la humedad
3441046	Poblado La Hilera	poblado la hilera	Tacuarembó	Uruguay	-32.0786	-55.6581	0	la hilera
3441047	Poblado La Chilca	poblado la chilca	Tacuarembó	Uruguay	-32.0500	-54.6333	0	la chirca
3441048	Guaviyú de Arapey	guaviyu de arapey	Salto	Uruguay	-31.0888	-56.6874	0	guaviyu,paso guaviyu del arapey,poblado guaviyu
3441049	Poblado Goyo Martínez	poblado goyo martinez	Tacuarembó	Uruguay	-31.9000	-55.8833	0	goyo martinez
3441050	Poblado Godoy	poblado godoy	Tacuarembó	Uruguay	-31.7667	-56.0167	0	godoy
3441051	Echeverry	echeverry	Tacuarembó	Uruguay	-31.6936	-55.9655	0	poblado echeverry
3441052	Poblado del Turupí	poblado del turupi	Tacuarembó	Uruguay	-32.1833	-55.2833	0	turupi
3441053	Poblado de los Morales	poblado de los morales	Tacuarembó	Uruguay	-32.4000	-55.3500	0	rincon de pereyra
3441054	Poblado de los Cuadrados	poblado de los cuadrados	Tacuarembó	Uruguay	-32.1667	-55.9500	0	los cuadrado
3441055	Poblado del Minuano	poblado del minuano	Tacuarembó	Uruguay	-32.4500	-55.0333	0	minuano
3441056	Poblado de Heriberto	poblado de heriberto	Tacuarembó	Uruguay	-31.8167	-55.5000	0	heriberto
3441057	Poblado de Castro	poblado de castro	Durazno	Uruguay	-32.8333	-56.4333	0	los castros
3441058	Poblado Cerro del Pastoreo	poblado cerro del pastoreo	Tacuarembó	Uruguay	-31.7000	-56.1000	0	cerro pastoreo
3441059	Poblado Cerro Chato	poblado cerro chato	Tacuarembó	Uruguay	-32.4500	-56.0333	0	cerro chato
3441060	Poblado Cerro Batoví	poblado cerro batovi	Tacuarembó	Uruguay	-31.8833	-56.0000	0	cerro batovi
3441061	Poblado Celeste	poblado celeste	Salto	Uruguay	-31.3150	-57.1200	0	celeste
3441062	Poblado Berruti	poblado berruti	Rivera	Uruguay	-31.4333	-55.2333	0	berruti
3441063	Poblado Batoví	poblado batovi	Tacuarembó	Uruguay	-31.9167	-55.9333	0	batovi
3441064	Playa Verde	playa verde	Maldonado	Uruguay	-34.8324	-55.3060	0	
3441068	Platón	platon	Rivera	Uruguay	-31.0000	-55.6833	0	
3441071	Plácido Rosas	placido rosas	Cerro Largo	Uruguay	-32.7553	-53.7176	0	rosas
3441074	Piriápolis	piriapolis	Maldonado	Uruguay	-34.8629	-55.2747	7968	
3441076	Pirarajá	piraraja	Lavalleja	Uruguay	-33.7397	-54.7574	0	santa maria,santa maria del piraraja
3441080	Pueblo Pintos	pueblo pintos	Flores	Uruguay	-33.8840	-56.8384	0	pintos
3441082	Pintado Grande	pintado grande	Artigas	Uruguay	-30.5158	-56.4230	0	
3441087	Pintado	pintado	Florida	Uruguay	-33.8347	-56.3070	0	
3441091	Piñera	pinera	Paysandú	Uruguay	-32.3269	-57.0486	0	
3441092	Pinchazo	pinchazo	Salto	Uruguay	-31.3000	-57.1000	0	
3441097	Piedritas	piedritas	Canelones	Uruguay	-34.3333	-55.6500	0	
3441102	Piedra Sola	piedra sola	Paysandú	Uruguay	-32.0829	-56.3098	0	
3441111	Piedras de Afilar	piedras de afilar	Canelones	Uruguay	-34.7419	-55.5189	0	
3441114	Piedras Coloradas	piedras coloradas	Paysandú	Uruguay	-32.3718	-57.6090	1094	
3441122	Piedras Blancas	piedras blancas	Montevideo	Uruguay	-34.8286	-56.1394	0	balneario piedras blancas
3441147	Piedra Pintada	piedra pintada	Artigas	Uruguay	-30.5242	-56.3527	0	colonia pintado,pintado colonia agricola
3441150	Piedra del Toro	piedra del toro	Canelones	Uruguay	-34.7011	-55.8828	0	
3441196	Peralta	peralta	Tacuarembó	Uruguay	-32.4938	-56.3612	0	
3441198	Pepe Núñez	pepe nunez	Salto	Uruguay	-31.4543	-56.3868	0	
3441205	Peñarol	penarol	Montevideo	Uruguay	-34.8167	-56.1833	0	penarol lavalleja
3441206	Peñarol	penarol	Cerro Largo	Uruguay	-31.7833	-54.3333	0	
3441230	Pedrera	pedrera	Canelones	Uruguay	-34.5833	-55.8333	0	
3441239	Pedernal	pedernal	Canelones	Uruguay	-34.3667	-55.7833	0	
3441243	Paysandú	paysandu	Paysandú	Uruguay	-32.3171	-58.0807	81550	ciudad de paysandu
3441247	Pavón	pavon	San José	Uruguay	-34.3117	-56.9044	0	
3441258	Paso Toscas	paso toscas	Canelones	Uruguay	-34.4500	-56.2500	0	
3441259	Paso de Soca	paso de soca	Río Negro	Uruguay	-32.6335	-56.7347	0	paso soca
3441260	Paso del Potrero	paso del potrero	Salto	Uruguay	-31.4380	-56.8383	0	paso del potrero de arerungua,paso potrero
3441261	Paso Pereira	paso pereira	Cerro Largo	Uruguay	-32.4667	-55.2333	0	
3441262	Paso Molino	paso molino	Montevideo	Uruguay	-34.8571	-56.2192	0	paso del molino
3441266	Paso Francos	paso francos	Canelones	Uruguay	-34.4500	-56.2833	0	
3441267	Paso de Piriz	paso de piriz	Treinta y Tres	Uruguay	-33.0500	-54.0667	0	
3441268	Paso de Pache	paso de pache	Canelones	Uruguay	-34.4291	-56.2818	0	
3441269	Paso del Tapado	paso del tapado	Rivera	Uruguay	-31.2500	-55.3333	0	
3441271	Paso del Parque	paso del parque	Tacuarembó	Uruguay	-31.9000	-54.7833	0	
3441273	Paso de los Toros	paso de los toros	Tacuarembó	Uruguay	-32.8167	-56.5167	12985	santa isabel
3441274	Los Mellizos	los mellizos	Río Negro	Uruguay	-32.5198	-57.1591	0	paso de los mellizos
3441275	Paso de los Carros	paso de los carros	Paysandú	Uruguay	-31.9803	-57.4324	0	
3441276	Paso de León	paso de leon	Artigas	Uruguay	-30.1270	-57.0882	0	paso del leon
3441279	Paso del Cerro	paso del cerro	Tacuarembó	Uruguay	-31.4782	-55.8332	0	
3441280	Paso del Centurión	paso del centurion	Cerro Largo	Uruguay	-32.1667	-53.7500	0	
3441281	Paso del Bañado	paso del banado	Rocha	Uruguay	-34.2000	-53.9333	0	
3441282	Paso de las Piedras	paso de las piedras	Cerro Largo	Uruguay	-32.5167	-53.4833	0	
3441283	Paso de las Piedras	paso de las piedras	Salto	Uruguay	-31.6667	-56.6333	0	
3441284	Paso de las Carretas	paso de las carretas	Tacuarembó	Uruguay	-31.5634	-56.0482	0	
3441285	Paso de la Laguna	paso de la laguna	Salto	Uruguay	-30.9667	-57.5333	0	
3441286	Paso de la Horqueta	paso de la horqueta	Colonia	Uruguay	-34.2377	-57.8815	0	
3441287	Paso de la Cadena	paso de la cadena	Canelones	Uruguay	-34.4423	-56.1484	0	
3441289	Paso de Ceferino	paso de ceferino	Tacuarembó	Uruguay	-31.5197	-56.0766	0	pablado paso de ceferino,paso ceferino
3441290	Paso de Antolín	paso de antolin	Colonia	Uruguay	-34.2000	-57.7833	0	paso antolin
3441291	Paso Cementerio	paso cementerio	Salto	Uruguay	-31.4027	-56.7420	0	
3441292	Paso de Carrasco	paso de carrasco	Canelones	Uruguay	-34.8603	-56.0522	15393	
3441294	Paso Ataques	paso ataques	Rivera	Uruguay	-31.1000	-55.6667	0	estacion ataques,paso de ataques,passo de ataques
3441308	Parallé	paralle	Rocha	Uruguay	-34.2215	-54.3161	0	
3441316	Parada Herrería	parada herreria	Salto	Uruguay	-31.3670	-57.7923	0	
3441354	Pando	pando	Canelones	Uruguay	-34.7172	-55.9584	24047	villa de pando
3441358	Pan de Azúcar	pan de azucar	Maldonado	Uruguay	-34.7787	-55.2358	6597	
3441370	Palomas	palomas	Salto	Uruguay	-31.0809	-57.6093	0	
3441377	Palmitas	palmitas	Soriano	Uruguay	-33.5072	-57.8008	2123	
3441384	Palma Sola	palma sola	Artigas	Uruguay	-30.6833	-57.5167	0	
3441391	Palmar de Quebracho	palmar de quebracho	Paysandú	Uruguay	-31.8900	-57.7339	0	palmares de quebracho
3441392	Palmar de Castillos	palmar de castillos	Rocha	Uruguay	-34.2661	-53.9351	0	castillos,palmares de castillos
3441399	Palma	palma	Artigas	Uruguay	-30.6000	-57.6833	0	
3441414	Pajas Blancas	pajas blancas	Montevideo	Uruguay	-34.8675	-56.3334	0	playa pajas blancas
3441420	Paguero	paguero	Artigas	Uruguay	-30.6374	-56.7686	0	
3441421	Padula	padula	Treinta y Tres	Uruguay	-33.0000	-53.6333	0	puerto gomez
3441436	Oribe	oribe	Salto	Uruguay	-31.5000	-57.1167	0	
3441437	Orgoroso	orgoroso	Paysandú	Uruguay	-32.3800	-57.5173	0	
3441438	Ordeig	ordeig	San José	Uruguay	-34.7040	-56.7071	0	
3441439	Oratorio	oratorio	Rocha	Uruguay	-33.9833	-53.9833	0	el oratorio
3441441	Ombúes de Oribe	ombues de oribe	Durazno	Uruguay	-33.2962	-56.3558	0	
3441442	Ombúes de Lavalle	ombues de lavalle	Colonia	Uruguay	-33.9378	-57.8096	3390	colonia ombues de lavalle
3441456	Olivera	olivera	Salto	Uruguay	-31.1190	-56.8781	0	
3441475	Nuevo París	nuevo paris	Montevideo	Uruguay	-34.8500	-56.2333	0	balneario nuevo paris
3441476	Nuevo Berlín	nuevo berlin	Río Negro	Uruguay	-32.9797	-58.0586	2450	
3441481	Nueva Palmira	nueva palmira	Colonia	Uruguay	-33.8703	-58.4118	9857	
3441483	Nueva Helvecia	nueva helvecia	Colonia	Uruguay	-34.3000	-57.2333	10054	
3441484	Nueva Carrara	nueva carrara	Maldonado	Uruguay	-34.7180	-55.2623	0	
3441499	Nico Pérez	nico perez	Florida	Uruguay	-33.4820	-55.1550	0	
3441540	Nando	nando	Cerro Largo	Uruguay	-32.1743	-54.0847	0	chuy,el chuy
3441544	Musi	musi	Salto	Uruguay	-31.0833	-56.5167	0	
3441556	Mouriño	mourino	Durazno	Uruguay	-32.9000	-56.1333	0	pueblo mourino
3441562	Morató	morato	Paysandú	Uruguay	-32.3790	-56.6979	0	ovidio morato
3441570	Montevideo Chico	montevideo chico	Paysandú	Uruguay	-32.2500	-56.5167	0	
3441575	Montevideo	montevideo	Montevideo	Uruguay	-34.9033	-56.1882	1270737	ciudad de montevideo,montevideu
3441577	Montes	montes	Canelones	Uruguay	-34.4934	-55.5622	1760	
3441597	Molles del Pescado	molles del pescado	Florida	Uruguay	-33.4667	-55.2000	0	
3441600	Molles Chico	molles chico	Florida	Uruguay	-33.5000	-55.2167	0	
3441637	Molles	molles	Durazno	Uruguay	-33.0500	-56.4833	0	carlos reyles
3441643	Moirones	moirones	Rivera	Uruguay	-31.6043	-54.9855	0	poblado moirones
3441653	Minuano	minuano	Colonia	Uruguay	-34.3633	-57.4508	0	cantera del minuano,poblado del minuano
3441654	Minuano	minuano	Cerro Largo	Uruguay	-32.0667	-53.7667	0	
3441659	Minas de Corrales	minas de corrales	Rivera	Uruguay	-31.5738	-55.4708	3788	corrales
3441665	Minas	minas	Lavalleja	Uruguay	-34.3759	-55.2377	38645	ciudad de minas,lavalleja
3441674	Migues	migues	Canelones	Uruguay	-34.4876	-55.6279	2109	miguez
3441679	Miguelete	miguelete	Colonia	Uruguay	-34.0065	-57.6479	999	colonia miguelete
3441681	Merinos	merinos	Paysandú	Uruguay	-32.3849	-56.9043	528	
3441684	Mercedes	mercedes	Soriano	Uruguay	-33.2524	-58.0305	43543	ciudad de mercedes
3441686	Mendoza Chico	mendoza chico	Florida	Uruguay	-34.2375	-56.2167	0	
3441691	Mendoza	mendoza	Florida	Uruguay	-34.2821	-56.2144	0	
3441692	Mendizabal	mendizabal	Treinta y Tres	Uruguay	-33.0500	-54.1500	0	poblado mendizabal
3441695	Menafra	menafra	Río Negro	Uruguay	-32.5582	-57.4846	0	
3441702	Melo	melo	Cerro Largo	Uruguay	-32.3682	-54.1641	56013	ciudad de melo
3441742	Medina	medina	Treinta y Tres	Uruguay	-33.1167	-54.8333	0	
3441744	Mederos	mederos	Cerro Largo	Uruguay	-32.9000	-55.2333	0	
3441764	Mataojo Chico	mataojo chico	Salto	Uruguay	-31.1833	-56.2833	0	
3441781	Mataojo	mataojo	Canelones	Uruguay	-34.5000	-56.3833	0	
3441782	Pueblo Fernández	pueblo fernandez	Salto	Uruguay	-31.1785	-56.3676	0	fernandez,mataojito,mataojo
3441789	Masoller	masoller	Artigas	Uruguay	-31.0834	-56.0041	240	
3441795	Martín Chico	martin chico	Colonia	Uruguay	-34.1612	-58.2071	0	
3441797	Maroñas	maronas	Montevideo	Uruguay	-34.8500	-56.1167	0	
3441803	Mariscala	mariscala	Lavalleja	Uruguay	-34.0408	-54.7773	1626	la mariscala
3441807	Marincho	marincho	Flores	Uruguay	-33.2333	-57.1333	0	
3441812	María Isabel	maria isabel	Cerro Largo	Uruguay	-33.8000	-54.0000	0	
3441813	María Cejas	maria cejas	Durazno	Uruguay	-33.0833	-56.1833	0	arroyo maria cejas
3441814	María Albina	maria albina	Treinta y Tres	Uruguay	-33.3900	-54.6783	0	villa maria albina
3441846	Mangrullo	mangrullo	Cerro Largo	Uruguay	-32.1167	-54.0667	0	
3441853	Manga	manga	Montevideo	Uruguay	-34.8167	-56.1000	0	
3441870	Manantiales	manantiales	Maldonado	Uruguay	-34.9045	-54.8263	0	playa manantiales
3441894	Maldonado	maldonado	Maldonado	Uruguay	-34.8979	-54.9502	102000	san fernando de maldonado
3441903	Mal Abrigo	mal abrigo	San José	Uruguay	-34.1470	-56.9526	0	mal abriga
3441909	Maguna	maguna	Lavalleja	Uruguay	-33.4667	-54.6500	0	
3441920	Machado	machado	Soriano	Uruguay	-33.8667	-57.0000	0	
3441921	Machado	machado	Durazno	Uruguay	-33.3500	-55.6167	0	
3441927	Lunarejo	lunarejo	Rivera	Uruguay	-31.1000	-55.9833	0	
3441935	Los Vásquez	los vasquez	Tacuarembó	Uruguay	-31.8833	-55.4333	0	poblado vasquez,vazquez
3441936	Los Titanes	los titanes	Canelones	Uruguay	-34.7798	-55.5670	0	balneario los titanes
3441937	Los Talas	los talas	Maldonado	Uruguay	-34.0931	-54.4906	0	
3441938	Los Talas	los talas	Lavalleja	Uruguay	-33.3333	-54.7833	0	
3441939	Los Rosanos	los rosanos	Tacuarembó	Uruguay	-31.8169	-56.1758	0	
3441940	Los Potreros	los potreros	Rivera	Uruguay	-31.2500	-55.9500	0	
3441944	Los Novillos	los novillos	Tacuarembó	Uruguay	-31.9833	-55.6833	0	novillos,poblado de los novillos,poblado paso de los novillos
3441948	Los Mezquitas	los mezquitas	Durazno	Uruguay	-32.9000	-56.0833	0	
3441950	Los Furtados	los furtados	Tacuarembó	Uruguay	-32.2500	-55.7500	0	
3441951	Los Furtado	los furtado	Tacuarembó	Uruguay	-32.2667	-55.9000	0	
3441952	Los Feos	los feos	Tacuarembó	Uruguay	-32.3000	-55.3333	0	
3441953	Los Cerros de San Juan	los cerros de san juan	Colonia	Uruguay	-34.2187	-57.9307	0	
3441954	Los Cerrillos	los cerrillos	Canelones	Uruguay	-34.6050	-56.3564	2508	cerrillos
3441955	Zeballos	zeballos	Paysandú	Uruguay	-32.0457	-57.4164	0	los ceballos
3441956	Los Camejos	los camejos	Treinta y Tres	Uruguay	-33.1167	-54.8167	0	
3441958	Los Ahogados	los ahogados	Flores	Uruguay	-33.5333	-56.9333	0	
3441959	Los Agregados	los agregados	Durazno	Uruguay	-32.7833	-55.9000	0	
3441962	Lorenzo Geyres	lorenzo geyres	Paysandú	Uruguay	-32.0771	-57.9168	0	constancia,queguay
3441968	Lomas de Carmelo	lomas de carmelo	Colonia	Uruguay	-34.0132	-58.2781	0	
3441977	Lluveras	lluveras	Salto	Uruguay	-31.1015	-57.0641	0	
3441988	Libertad	libertad	San José	Uruguay	-34.6346	-56.6174	10166	liberfad
3442010	Lavaderos	lavaderos	Montevideo	Uruguay	-34.9000	-56.1000	0	lavaderos del este
3442031	Laureles	laureles	Rivera	Uruguay	-31.6833	-55.4333	0	poblado laureles
3442032	Laureles	laureles	Salto	Uruguay	-31.4990	-57.5255	0	bella aurora
3442033	Laureles	laureles	Tacuarembó	Uruguay	-31.3667	-55.8500	0	
3442039	La Unión	la union	Río Negro	Uruguay	-32.7500	-57.7500	0	
3442040	La Tuna	la tuna	Canelones	Uruguay	-34.7808	-55.5617	0	las tunas,playa de la tuna,playa la tuna
3442044	La Tentación	la tentacion	Paysandú	Uruguay	-32.4862	-57.7451	0	
3442045	La Tentaciõn	la tentacion	Paysandú	Uruguay	-32.4833	-57.7500	0	
3442047	Las Violetas	las violetas	Flores	Uruguay	-33.6000	-57.1333	0	
3442049	Las Toscas	las toscas	Canelones	Uruguay	-34.7646	-55.7379	0	balneario las toscas
3442050	Las Toscas	las toscas	Canelones	Uruguay	-34.7333	-55.7167	3146	
3442051	Las Toscas	las toscas	Tacuarembó	Uruguay	-32.1766	-55.0143	0	paso de las toscas
3442053	Las Ratas	las ratas	Cerro Largo	Uruguay	-32.0833	-54.2500	0	
3442057	Las Piedras	las piedras	Canelones	Uruguay	-34.7302	-56.2191	69682	piedras,san isidrio,villa de las piedras
3442058	Las Piedras	las piedras	Artigas	Uruguay	-30.2620	-57.5817	2185	
3442064	Las Garzas	las garzas	Rocha	Uruguay	-34.6967	-54.3247	0	balneario las garzas
3442066	Las Flores	las flores	Maldonado	Uruguay	-34.8152	-55.3271	0	flores,playa las flores
3442067	Las Flores	las flores	Maldonado	Uruguay	-34.7500	-55.3333	0	
3442068	Las Flores	las flores	Paysandú	Uruguay	-32.3964	-57.5709	0	
3442069	Las Flores	las flores	Tacuarembó	Uruguay	-31.8167	-55.2167	0	carpinteria,poblado las flores
3442071	Lascano	lascano	Rocha	Uruguay	-33.6724	-54.2065	6976	lazcano
3442072	Las Cañas	las canas	Durazno	Uruguay	-32.9333	-55.5167	0	canas,puntas de las canas
3442073	Las Brujas	las brujas	Canelones	Uruguay	-34.6880	-56.4030	0	
3442074	Larrosa	larrosa	Lavalleja	Uruguay	-33.3833	-55.0833	0	
3442076	Larrayos	larrayos	Tacuarembó	Uruguay	-32.1667	-55.0167	0	
3442084	La Querencia	la querencia	Canelones	Uruguay	-34.6333	-55.6167	0	
3442085	Lapuente	lapuente	Rivera	Uruguay	-31.4734	-54.9655	0	la puente,poblado lapuente,yaguan,yaguari
3442086	Lapuente	lapuente	Rivera	Uruguay	-31.4167	-54.9167	321	
3442094	La Pedrera	la pedrera	Rocha	Uruguay	-34.5921	-54.1235	225	balneario la pedrera,playa la pedrera,punta rubia
3442095	La Pedrera	la pedrera	Flores	Uruguay	-33.5000	-56.8667	0	
3442096	La Pedrera	la pedrera	Cerro Largo	Uruguay	-32.3500	-54.1333	0	
3442098	La Paz	la paz	Canelones	Uruguay	-34.7603	-56.2259	19913	
3442099	La Paz	la paz	Colonia	Uruguay	-34.3477	-57.3096	0	colonia piamontesa,pueblo de la paz,villa de la paz
3442100	La Paraguaya	la paraguaya	Soriano	Uruguay	-33.5833	-58.0833	0	canada paraguaya
3442105	La Paloma	la paloma	Rocha	Uruguay	-34.6627	-54.1645	3495	puerto de la paloma
3442106	La Paloma	la paloma	Durazno	Uruguay	-32.7269	-55.5827	1567	
3442113	La Mina	la mina	Cerro Largo	Uruguay	-31.9000	-54.1500	0	
3442114	La Micaela	la micaela	Cerro Largo	Uruguay	-32.6333	-53.9000	0	
3442118	La Mazamorra	la mazamorra	Durazno	Uruguay	-32.5333	-55.5000	0	
3442119	La Macana	la macana	Florida	Uruguay	-34.0358	-56.1932	0	
3442121	La Lata	la lata	Cerro Largo	Uruguay	-31.7333	-54.4167	0	
3442135	La Florida	la florida	Río Negro	Uruguay	-32.7484	-57.8023	0	
3442138	La Floresta	la floresta	Canelones	Uruguay	-34.7557	-55.6814	1107	floresta
3442139	La Estanzuela	la estanzuela	Colonia	Uruguay	-34.3288	-57.7228	0	estanzuela
3442140	La Esperanza	la esperanza	Cerro Largo	Uruguay	-33.0000	-55.1333	0	
3442144	Ladrillos	ladrillos	Lavalleja	Uruguay	-33.7500	-55.2833	0	
3442146	La Cuchilla	la cuchilla	Cerro Largo	Uruguay	-32.6043	-53.3918	0	
3442149	La Cruz	la cruz	Florida	Uruguay	-33.9299	-56.2385	0	
3442150	La Coronilla	la coronilla	Rocha	Uruguay	-33.8943	-53.5158	0	balneario la coronilla
3442151	La Coronilla	la coronilla	Rocha	Uruguay	-33.5579	-53.8580	510	coronilla
3442153	La Chiva	la chiva	Treinta y Tres	Uruguay	-33.2500	-54.0167	0	
3442156	La Calera	la calera	Rivera	Uruguay	-31.4500	-55.4167	0	calera
3442157	La Calavera	la calavera	Treinta y Tres	Uruguay	-32.9333	-54.2667	0	
3442158	La Bolsa	la bolsa	Salto	Uruguay	-31.2500	-57.2000	0	
3442159	La Bolsa	la bolsa	Salto	Uruguay	-31.0521	-57.0357	0	
3442160	La Bolsa	la bolsa	Artigas	Uruguay	-30.8461	-56.3366	0	
3442162	La Barra	la barra	Maldonado	Uruguay	-34.9120	-54.8540	0	
3442163	La Barra	la barra	Rocha	Uruguay	-34.3350	-53.7953	0	
3442164	La Alegría	la alegria	Durazno	Uruguay	-32.6000	-55.5833	0	
3442165	Kiyú	kiyu	San José	Uruguay	-34.6941	-56.7496	0	
3442168	Kilómetro 71	kilometro 71	Florida	Uruguay	-34.3667	-56.4000	0	
3442194	Julio María Sanz	julio maria sanz	Treinta y Tres	Uruguay	-33.1500	-54.1500	0	
3442199	Juan Soler	juan soler	San José	Uruguay	-34.3232	-56.8043	0	
3442206	Juan L. Lacaze	juan l lacaze	Colonia	Uruguay	-34.4189	-57.4528	12816	j l lacaze,juan lacaze,pueblo juan l lacaze
3442208	Juan José Castro	juan jose castro	Flores	Uruguay	-33.4940	-56.7441	0	juan j castro
3442221	José Pedro Varela	jose pedro varela	Lavalleja	Uruguay	-33.4545	-54.5359	5118	j p varela,jose p varela
3442228	José Ignacio	jose ignacio	San José	Uruguay	-34.6833	-56.7333	0	
3442229	José Ignacio	jose ignacio	Maldonado	Uruguay	-34.8443	-54.6373	0	
3442231	José Enrique Rodó	jose enrique rodo	Soriano	Uruguay	-33.6962	-57.5315	2120	drabble,drable,e robo,j e rodo,rodo
3442233	José Batlle y Ordóñez	jose batlle y ordonez	Lavalleja	Uruguay	-33.4740	-55.1460	2203	batlle y ordonez
3442236	Joaquín Suárez	joaquin suarez	Canelones	Uruguay	-34.7350	-56.0347	6570	j suarez,pueblo joaquin suarez,suarez
3442238	Juanicó	juanico	Canelones	Uruguay	-34.5945	-56.2533	1305	joanico
3442239	Jiménez	jimenez	Durazno	Uruguay	-33.0000	-55.7833	0	
3442244	Javier de Viana	javier de viana	Artigas	Uruguay	-30.4331	-56.7849	140	
3442245	Jaureguiberry	jaureguiberry	Canelones	Uruguay	-34.7861	-55.4046	0	balneario jaureguiberry
3442248	Ituzaingó	ituzaingo	Montevideo	Uruguay	-34.8500	-56.1167	0	pueblo ituzaingo
3442249	Ituzaingó	ituzaingo	San José	Uruguay	-34.4203	-56.4249	771	
3442255	Itapebí	itapebi	Salto	Uruguay	-31.2862	-57.7050	0	itapeby
3442263	Ismael Cortinas	ismael cortinas	Colonia	Uruguay	-33.4167	-57.0667	0	
3442285	Isla Patrulla	isla patrulla	Treinta y Tres	Uruguay	-32.9833	-54.5833	0	maria isabel,villa maria isabel isla de patrulla
3442299	Isidoro Noblía	isidoro noblia	Cerro Largo	Uruguay	-31.9622	-54.1231	2331	
3442308	Ingenio José Serrato	ingenio jose serrato	Treinta y Tres	Uruguay	-33.2500	-53.9167	0	
3442311	Ingeniero Luis Andreoni	ingeniero luis andreoni	Lavalleja	Uruguay	-34.4149	-55.5056	0	ingeniero andreoni
3442328	Independencia	independencia	Florida	Uruguay	-34.3517	-56.3983	0	
3442336	Illescas	illescas	Florida	Uruguay	-33.6089	-55.3315	0	
3442345	Hospital	hospital	Rivera	Uruguay	-31.6833	-54.6500	0	poblado del hospital
3442359	Horqueta	horqueta	Rocha	Uruguay	-34.1167	-53.9500	0	horqueta de castillos
3442398	Guichón	guichon	Paysandú	Uruguay	-32.3585	-57.1978	5051	
3442400	Guerrero	guerrero	Soriano	Uruguay	-33.8500	-57.6833	0	
3442418	Guayabos	guayabos	Paysandú	Uruguay	-32.2692	-57.3159	0	
3442439	Guaviyú	guaviyu	Rivera	Uruguay	-31.4833	-54.8333	0	
3442450	Gregorio Aznáres	gregorio aznares	Maldonado	Uruguay	-34.7466	-55.3967	0	gregorio aznarez
3442453	Grecco	grecco	Río Negro	Uruguay	-32.8145	-57.0440	0	greco,las flores
3442513	González	gonzalez	San José	Uruguay	-34.2292	-56.8742	0	
3442514	González	gonzalez	Durazno	Uruguay	-33.0833	-55.9667	0	
3442516	Goñi	goni	Florida	Uruguay	-33.5203	-56.4129	0	estacion goni
3442517	Goní	goni	Florida	Uruguay	-33.4833	-56.4833	0	
3442525	Gervasio	gervasio	Rocha	Uruguay	-33.8833	-53.5000	0	
3442526	Gerona	gerona	Maldonado	Uruguay	-34.7649	-55.2555	0	
3442528	General Enrique Martínez	general enrique martinez	Treinta y Tres	Uruguay	-33.2039	-53.8052	1430	charqueada,enrique martinez,la charqueada,poblado general enrique martinez,pueblo la charqueada
3442529	Villa General Borges	villa general borges	Río Negro	Uruguay	-32.5550	-57.3882	0	general borges,villa borges
3442546	Garzón	garzon	Maldonado	Uruguay	-34.5913	-54.5450	0	estacion garzon
3442551	Garibaldi	garibaldi	Salto	Uruguay	-31.3393	-57.8274	354	
3442564	Fray Marcos	fray marcos	Florida	Uruguay	-34.1939	-55.7345	2701	
3442568	Fray Bentos	fray bentos	Río Negro	Uruguay	-33.1165	-58.3107	26297	villa de fray bentos,villa fray bentos
3442570	Franquia	franquia	Artigas	Uruguay	-30.2127	-57.5924	148	
3442582	Fraile Muerto	fraile muerto	Cerro Largo	Uruguay	-32.5167	-54.5333	3168	frayle muerto
3442585	Florida	florida	Florida	Uruguay	-34.1003	-56.2148	36471	ciudad de la florida
3442596	Florentino	florentino	Salto	Uruguay	-31.3000	-57.1333	0	
3442597	Florencio Sánchez	florencio sanchez	Colonia	Uruguay	-33.8779	-57.3717	3716	
3442598	Flor de Maroñas	flor de maronas	Montevideo	Uruguay	-34.8500	-56.1167	0	balneario flor de maronas
3442602	Ferrer	ferrer	Florida	Uruguay	-33.4833	-55.5667	0	
3442603	Ferreira	ferreira	Salto	Uruguay	-31.1019	-56.9562	0	
3442604	Fernández	fernandez	Cerro Largo	Uruguay	-32.0000	-54.1333	0	
3442611	Federación	federacion	Paysandú	Uruguay	-32.0380	-57.3183	0	
3442629	Falagian	falagian	Lavalleja	Uruguay	-34.3667	-55.1667	0	
3442634	Fagúndez	fagundez	Artigas	Uruguay	-30.6989	-56.5847	0	
3442641	Estanzuela	estanzuela	Colonia	Uruguay	-34.3000	-57.7333	0	
3442654	Estación Migues	estacion migues	Canelones	Uruguay	-34.5243	-55.6251	0	
3442661	Espinillo	espinillo	Soriano	Uruguay	-33.6167	-58.2833	0	
3442665	Espinillar	espinillar	Lavalleja	Uruguay	-33.4667	-54.2000	0	
3442670	Esperanza	esperanza	Paysandú	Uruguay	-32.3498	-57.9483	0	colonia esperanza,estacion esperanza
3442673	Escudero	escudero	San José	Uruguay	-34.2167	-57.0000	0	
3442682	Empalme Sauce	empalme sauce	Canelones	Uruguay	-34.7153	-56.0733	0	
3442683	Empalme Olmos	empalme olmos	Canelones	Uruguay	-34.6975	-55.8927	4199	estacion olmos,olmos
3442684	El Tropiezo	el tropiezo	Salto	Uruguay	-31.4000	-57.7833	0	tropiezo
3442685	El Tarugo	el tarugo	Paysandú	Uruguay	-32.0000	-57.3000	0	tarugo
3442686	El Tala	el tala	Flores	Uruguay	-33.2034	-57.4125	0	
3442687	El Semillero	el semillero	Colonia	Uruguay	-34.3359	-57.6906	0	
3442688	Sauce	sauce	Río Negro	Uruguay	-32.9052	-57.7318	0	el sauce
3442692	El Maturrango	el maturrango	Rocha	Uruguay	-34.0667	-53.9333	0	maturrango
3442697	El Infiernillo	el infiernillo	Florida	Uruguay	-33.9333	-55.6833	0	
3442699	El Hueco	el hueco	Florida	Uruguay	-33.9500	-55.8500	0	
3442700	El Horno	el horno	Paysandú	Uruguay	-31.9836	-57.4850	0	
3442701	El General	el general	Colonia	Uruguay	-34.4260	-57.8296	0	
3442702	El Eucalipto	el eucalipto	Paysandú	Uruguay	-31.8990	-57.2629	0	el eucaliptus,eucaliptus
3442703	El Chajá	el chaja	Treinta y Tres	Uruguay	-33.0167	-53.9500	0	
3442704	El Chaco	el chaco	Durazno	Uruguay	-32.9667	-55.4000	0	
3442705	El Chaco	el chaco	Paysandú	Uruguay	-31.9590	-57.5133	0	
3442706	El Cerro	el cerro	Colonia	Uruguay	-33.9815	-58.2822	0	
3442708	El Ceibo	el ceibo	Rocha	Uruguay	-33.5167	-53.7833	0	
3442709	El Catete	el catete	Treinta y Tres	Uruguay	-32.9500	-54.2167	0	
3442711	El Caño	el cano	Colonia	Uruguay	-34.4000	-57.6667	0	
3442714	Egaña	egana	Soriano	Uruguay	-33.6023	-57.6269	0	pueblo egana
3442716	Ecilda Paullier	ecilda paullier	San José	Uruguay	-34.3578	-57.0488	2585	santa ecilda
3442718	Echevarría	echevarria	Canelones	Uruguay	-34.5333	-56.3167	0	echeverria
3442727	Durazno	durazno	Durazno	Uruguay	-33.3806	-56.5231	40279	duranzo
3442750	Dolores	dolores	Soriano	Uruguay	-33.5301	-58.2170	17174	
3442766	Dieciocho de Julio	18 de julio	Rocha	Uruguay	-33.6822	-53.5532	977	diez y ocho de julio,pueblo 18 de julia
3442767	Diecinueve de Abril	19 de abril	Rocha	Uruguay	-34.3628	-54.0672	0	pueblo 19 de abril
3442769	Díaz	diaz	Lavalleja	Uruguay	-33.1333	-54.9333	0	
3442778	Delta del Tigre	delta del tigre	San José	Uruguay	-34.7649	-56.3645	17973	
3442779	De los Pastores	de los pastores	Lavalleja	Uruguay	-33.1667	-54.9667	0	
3442785	Daymán	dayman	Salto	Uruguay	-31.5124	-57.9357	0	
3442786	Villa Darwin	villa darwin	Soriano	Uruguay	-33.1127	-57.6333	0	darwin
3442803	Curtina	curtina	Tacuarembó	Uruguay	-32.1500	-56.1167	1037	san maximo
3442805	Curticeras	curticeras	Rivera	Uruguay	-30.9667	-55.5500	0	
3442812	Cuñapirú	cunapiru	Rivera	Uruguay	-31.5333	-55.5833	0	
3442819	Cufré	cufre	Colonia	Uruguay	-34.1940	-57.1076	0	
3442828	Cuchilla Manguera	cuchilla manguera	Rivera	Uruguay	-31.3500	-55.3833	0	manguera,poblado cuchilla de la manguera
3442829	Cuchilla Grande	cuchilla grande	Cerro Largo	Uruguay	-32.6500	-54.4500	0	
3442830	Cuchilla de Peralta	cuchilla de peralta	Tacuarembó	Uruguay	-32.4919	-56.3550	0	
3442831	Cuchilla del Perdido	cuchilla del perdido	Soriano	Uruguay	-33.5833	-57.3000	0	
3442832	Cuchilla del Ombú	cuchilla del ombu	Tacuarembó	Uruguay	-31.7773	-55.6943	0	
3442833	Cuchilla Caraguatá	cuchilla caraguata	Tacuarembó	Uruguay	-32.2333	-54.9833	0	caraguata,poblado cuchilla caraguata
3442834	Cuchilla Alta	cuchilla alta	Canelones	Uruguay	-34.7910	-55.4992	0	balneario cuchilla alta
3442845	Cuaró	cuaro	Tacuarembó	Uruguay	-31.9000	-55.1333	0	
3442846	Cuaró	cuaro	Artigas	Uruguay	-30.6117	-56.9046	0	
3442850	Cruz de Piedra	cruz de piedra	Cerro Largo	Uruguay	-32.0333	-54.1833	0	
3442851	Cruz de los Caminos	cruz de los caminos	Canelones	Uruguay	-34.6346	-55.9629	0	
3442852	Cruz de los Caminos	cruz de los caminos	San José	Uruguay	-34.2500	-56.6833	0	
3442864	Costa de Víboras	costa de viboras	Colonia	Uruguay	-33.9333	-58.1667	0	costa de las viboras
3442865	Costa de San José	costa de san jose	Flores	Uruguay	-33.8500	-56.8833	0	costas de san jose
3442867	Costa Azul	costa azul	Canelones	Uruguay	-34.7652	-55.6588	0	balneario costa azul
3442870	Cortume	cortume	Rivera	Uruguay	-31.7833	-55.1500	0	
3442879	Correa	correa	Rocha	Uruguay	-33.3667	-53.6667	0	
3442895	Corrales	corrales	Lavalleja	Uruguay	-33.4667	-54.6667	0	
3442899	Corral de Piedra	corral de piedra	Flores	Uruguay	-33.8833	-56.4500	0	
3442925	Coronilla	coronilla	Tacuarembó	Uruguay	-31.9167	-54.7333	0	
3442926	Cordón	cordon	Montevideo	Uruguay	-34.9050	-56.1683	0	
3442933	Coquimbo	coquimbo	Soriano	Uruguay	-33.4500	-57.7333	0	
3442939	Villa Constitución	villa constitucion	Salto	Uruguay	-31.0691	-57.8495	2846	constitucion,constitution,pueblo constitucion
3442942	Constancia	constancia	Paysandú	Uruguay	-32.2066	-58.0074	0	
3442949	Conde	conde	Río Negro	Uruguay	-32.9333	-57.1167	0	
3442958	Conchillas	conchillas	Colonia	Uruguay	-34.1648	-58.0339	401	
3442980	Colonia Suiza	colonia suiza	Colonia	Uruguay	-34.3167	-57.2167	0	nueva helvecia
3442983	Colonia Rossell y Rius	colonia rossell y rius	Durazno	Uruguay	-33.1833	-55.7000	0	rossell y rius
3442984	Colonia Rosario	colonia rosario	Colonia	Uruguay	-34.4167	-57.2833	0	colonia piamontesa,colonia valdense
3442989	Nuevo Paysandú	nuevo paysandu	Paysandú	Uruguay	-32.2699	-58.0773	0	colonia nuevo paysandu
3442993	Colonia Lavalleja	colonia lavalleja	Salto	Uruguay	-31.0939	-57.0233	956	lavalleja
3442999	Colonia Jefferies	colonia jefferies	Treinta y Tres	Uruguay	-33.2500	-54.3333	0	
3443005	Colonia Estrella	colonia estrella	Colonia	Uruguay	-33.9640	-58.2893	0	
3443006	Colonia Española	colonia espanola	Colonia	Uruguay	-34.4000	-57.1667	0	espanola colonia agricola
3443007	Colonia España	colonia espana	Artigas	Uruguay	-30.3645	-57.6427	0	
3443009	Colonia Dieciocho de Julio	colonia dieciocho de julio	Salto	Uruguay	-31.3579	-57.8749	0	
3443010	Colonia Diecinueve de Abril	colonia diecinueve de abril	Paysandú	Uruguay	-32.3333	-57.8000	0	colonia 19 de abril
3443013	Colonia del Sacramento	colonia del sacramento	Colonia	Uruguay	-34.4626	-57.8398	32164	ciudad de la colonia del sacramento,colonia,colonia do sacramento,la ciudad de colonia,sacramento
3443019	Colonia Arrué	colonia arrue	Colonia	Uruguay	-34.0165	-58.1526	0	
3443021	Colonia América	colonia america	San José	Uruguay	-34.2000	-56.9833	0	
3443030	Colón	colon	Montevideo	Uruguay	-34.8000	-56.2333	0	villa colon
3443031	Colón	colon	Lavalleja	Uruguay	-33.8764	-54.7203	0	coion
3443036	Colla	colla	Colonia	Uruguay	-34.0667	-57.3500	0	
3443052	Clara	clara	Tacuarembó	Uruguay	-32.2241	-55.7322	0	
3443061	Chui	chui	Rocha	Uruguay	-33.6979	-53.4593	9675	chuy
3443077	Chilcas	chilcas	Florida	Uruguay	-33.5500	-55.6667	0	
3443112	Chapicuy	chapicuy	Paysandú	Uruguay	-31.6605	-57.8881	735	
3443133	Chamizo	chamizo	Florida	Uruguay	-34.2413	-55.9167	0	
3443134	Chamizo	chamizo	San José	Uruguay	-34.1667	-56.6833	0	
3443136	Chamberlain	chamberlain	Tacuarembó	Uruguay	-32.6886	-56.4774	0	
3443159	Chacarita	chacarita	Montevideo	Uruguay	-34.8500	-56.0833	0	balneario chacarita
3443160	Cerro Vera	cerro vera	Soriano	Uruguay	-33.1833	-57.4667	0	vera
3443164	Cerros de los Rochas	cerros de los rochas	Rocha	Uruguay	-34.1667	-53.8500	0	
3443166	Cerros Blancos	cerros blancos	Rivera	Uruguay	-31.7667	-54.8000	0	
3443169	Cerro Pelado del Este	cerro pelado del este	Rivera	Uruguay	-31.4705	-55.1538	0	
3443178	Cerro de las Cuentas	cerro de las cuentas	Cerro Largo	Uruguay	-32.6243	-54.5928	0	
3443179	Cerro de las Armas	cerro de las armas	Colonia	Uruguay	-34.0660	-57.7233	0	
3443181	Cerro Convento	cerro convento	Durazno	Uruguay	-32.7500	-55.6500	0	
3443183	Alejandro Gallinal	alejandro gallinal	Florida	Uruguay	-33.8625	-55.5426	1357	cerro colorado
3443189	Cerro Chato	cerro chato	Treinta y Tres	Uruguay	-33.1000	-55.1333	0	
3443190	Cerro Chato	cerro chato	Paysandú	Uruguay	-31.8628	-57.5400	0	
3443193	Cerro Caqueiro	cerro caqueiro	Rivera	Uruguay	-30.9333	-55.4833	0	
3443194	Cerro Alegre	cerro alegre	Soriano	Uruguay	-33.3333	-57.9500	0	
3443207	Cerrito	cerrito	Montevideo	Uruguay	-34.5702	-56.0814	0	
3443212	Cerrillada	cerrillada	Salto	Uruguay	-31.6500	-56.8333	0	
3443213	Cerrillada	cerrillada	Rivera	Uruguay	-31.4398	-54.7100	0	
3443214	Cerrezuelo	cerrezuelo	Durazno	Uruguay	-32.7667	-55.4333	0	
3443217	Centurión	centurion	Cerro Largo	Uruguay	-32.1448	-53.7884	0	latorre
3443220	Centro	centro	Montevideo	Uruguay	-34.9053	-56.1944	0	
3443253	Ceibal	ceibal	Durazno	Uruguay	-32.8833	-55.5167	0	
3443256	Cebollatí	cebollati	Rocha	Uruguay	-33.2670	-53.7942	1609	pueblo cebollati
3443261	Pueblo Cayetano	pueblo cayetano	Salto	Uruguay	-31.2422	-56.7711	0	cayetano
3443280	Casupá	casupa	Florida	Uruguay	-34.0999	-55.6481	2402	estacion casupa
3443289	Castillos	castillos	Rocha	Uruguay	-34.1987	-53.8592	7541	palmara de castillos,pueblo de san vicente de castillos,san vicente de castillos
3443290	Castillos	castillos	Soriano	Uruguay	-33.8833	-57.6667	0	castillo
3443301	Casa Blanca	casa blanca	Paysandú	Uruguay	-32.3968	-58.1615	0	casas blancas
3443326	Carpintería	carpinteria	Durazno	Uruguay	-32.8333	-56.1833	0	paso de carpinteria
3443341	Carmelo	carmelo	Colonia	Uruguay	-34.0002	-58.2840	18041	las viboras
3443342	Carlos Reyles	carlos reyles	Durazno	Uruguay	-33.0566	-56.4765	976	
3443344	Cardozo Chico	cardozo chico	Tacuarembó	Uruguay	-32.4566	-56.3070	0	
3443350	Cardoso	cardoso	Tacuarembó	Uruguay	-32.6435	-56.3266	0	cardozo,maximo tajes,pueblo cardozo
3443352	Cardona	cardona	Soriano	Uruguay	-33.8705	-57.3695	4600	
3443356	Cardal	cardal	Florida	Uruguay	-34.2906	-56.3889	1291	
3443365	Caraguatá	caraguata	Rivera	Uruguay	-31.7833	-54.7500	0	
3443372	Caraballo	caraballo	Río Negro	Uruguay	-32.9333	-57.6500	0	
3443376	Capurro	capurro	Montevideo	Uruguay	-34.8705	-56.2162	0	barrio de capurro
3443377	Capurro	capurro	San José	Uruguay	-34.4366	-56.4645	771	
3443389	Capilla del Sauce	capilla del sauce	Florida	Uruguay	-33.4671	-55.6285	0	
3443391	Capilla de Farruco	capilla de farruco	Durazno	Uruguay	-32.8833	-55.4167	0	capilla farruco
3443404	Cañitas	canitas	Cerro Largo	Uruguay	-32.3530	-53.8310	0	canas
3443408	Canepa	canepa	Lavalleja	Uruguay	-34.5167	-55.2500	0	
3443413	Canelones	canelones	Canelones	Uruguay	-34.5238	-56.2822	24185	guadalupe,villa de canelones
3443418	Candil	candil	Florida	Uruguay	-34.0667	-56.3000	0	
3443437	Cañas	canas	Tacuarembó	Uruguay	-31.3000	-56.0167	0	
3443443	Cañada Sauce	canada sauce	Cerro Largo	Uruguay	-32.4667	-54.3167	0	
3443444	Cañada Nieto	canada nieto	Soriano	Uruguay	-33.6987	-58.1090	0	
3443445	Cañada del Pueblo	canada del pueblo	Paysandú	Uruguay	-31.9476	-57.1820	0	
3443446	Cañada del Pueblo	canada del pueblo	Paysandú	Uruguay	-31.8333	-57.2500	0	
3443447	Cañada Chica	canada chica	Treinta y Tres	Uruguay	-33.3170	-53.9817	0	
3443449	Campo de Todos	campo de todos	Salto	Uruguay	-31.5596	-57.6140	0	
3443458	Campana	campana	Colonia	Uruguay	-34.0326	-57.9020	0	
3443462	Paso Campamento	paso campamento	Artigas	Uruguay	-30.7890	-56.7818	0	campamento
3443463	Came	came	Soriano	Uruguay	-33.8667	-57.6167	0	
3443470	Cambará	cambara	Salto	Uruguay	-31.1167	-56.4667	0	
3443472	Camaño	camano	Artigas	Uruguay	-30.5667	-56.8833	0	
3443496	Cabo Polonio	cabo polonio	Rocha	Uruguay	-34.4024	-53.7826	0	faro de polonio,faro del polonio,polonio
3443527	Buena Vista	buena vista	Cerro Largo	Uruguay	-32.1500	-54.2000	0	
3443528	Buena Unión	buena union	Rivera	Uruguay	-31.2333	-55.6333	0	
3443529	Buena Hora	buena hora	Colonia	Uruguay	-34.0765	-58.1329	0	buenahora
3443533	Buceo	buceo	Montevideo	Uruguay	-34.9000	-56.1333	0	
3443539	Brigadier General Diego Lamas	brigadier general diego lamas	Artigas	Uruguay	-30.7554	-57.0544	0	diego lamas
3443560	Boné	bone	Colonia	Uruguay	-34.0333	-57.8333	0	
3443564	Bolívar	bolivar	Canelones	Uruguay	-34.2224	-55.7296	0	
3443572	Boca del Rosario	boca del rosario	Colonia	Uruguay	-34.4332	-57.3336	0	
3443574	Blanquillos	blanquillos	Tacuarembó	Uruguay	-32.3500	-55.8333	0	blanquillo,poblado blanquillo
3443588	Blanquillo	blanquillo	Durazno	Uruguay	-32.7667	-55.6333	1084	
3443608	Bifurcación	bifurcacion	San José	Uruguay	-34.3167	-56.8000	0	
3443610	Biassini	biassini	Salto	Uruguay	-31.2759	-57.1241	345	
3443611	Biarritz	biarritz	Canelones	Uruguay	-34.7919	-55.5139	0	balneario biarritz
3443614	Bernabé Rivera	bernabe rivera	Artigas	Uruguay	-30.2983	-56.9705	0	
3443622	Belvedere	belvedere	Montevideo	Uruguay	-34.8500	-56.2167	0	
3443627	Bella Vista	bella vista	Maldonado	Uruguay	-34.8022	-55.3569	0	
3443628	Bella Vista	bella vista	Montevideo	Uruguay	-34.8774	-56.2005	0	barrio de bella vista
3443629	Bella Vista	bella vista	San José	Uruguay	-34.3167	-57.0000	0	
3443631	Bella Unión	bella union	Artigas	Uruguay	-30.2597	-57.5992	12200	santa rosa,santa rosa del cuareim
3443632	Bella Italia	bella italia	Montevideo	Uruguay	-34.8333	-56.1167	0	balneario bella italia
3443637	Bellaco	bellaco	Río Negro	Uruguay	-32.7639	-57.8837	0	
3443644	Belén	belen	Salto	Uruguay	-30.7872	-57.7758	2033	
3443645	Beisso	beisso	Paysandú	Uruguay	-32.3153	-57.0532	0	
3443650	Baygorria	baygorria	Durazno	Uruguay	-32.8768	-56.8134	0	rincon de baygorria
3443663	Barra Tapado	barra tapado	Salto	Uruguay	-31.6000	-56.7500	0	
3443671	Paso Barrancas	paso barrancas	Rocha	Uruguay	-33.6341	-53.8059	0	barrancas
3443673	Barra de Maldonado	barra de maldonado	Maldonado	Uruguay	-34.8667	-54.8667	0	
3443676	Barra del Chuy	barra del chuy	Rocha	Uruguay	-33.7491	-53.3794	905	balneario barra del chuy,barra do chuy,la barra
3443680	Barker	barker	Colonia	Uruguay	-34.2602	-57.4560	158	
3443688	Bañado de Rocha	banado de rocha	Tacuarembó	Uruguay	-31.6000	-55.8500	0	
3443689	Bañado de Rocha	banado de rocha	Tacuarembó	Uruguay	-31.5333	-55.8333	0	
3443693	Bañado de Medina	banado de medina	Cerro Largo	Uruguay	-32.4021	-54.3483	0	
3443697	Baltasar Brum	baltasar brum	Artigas	Uruguay	-30.7190	-57.3260	2531	cabellos,estacion isla cabello,estacion isla de cabello,isla cabello,isla cabellos,isla de cabellos,pueblo isla cabellos
3443700	Solís	solis	Maldonado	Uruguay	-34.7933	-55.3799	0	balneario solis
3443731	Diecinueve de Junio	19 de junio	Rocha	Uruguay	-33.6102	-54.3299	0	averias
3443737	Atlántida	atlantida	Canelones	Uruguay	-34.7719	-55.7584	5562	playa atlantida
3443753	Artilleros	artilleros	Colonia	Uruguay	-34.4255	-57.5763	0	
3443758	Artigas	artigas	Artigas	Uruguay	-30.4043	-56.4693	43897	san eugenio
3443760	Arrozal Victoria	arrozal victoria	Rocha	Uruguay	-33.3512	-53.8856	0	
3443761	Arrozal Treinta y Tres	arrozal treinta y tres	Treinta y Tres	Uruguay	-33.0426	-53.6970	0	
3443763	Arroyo Seco	arroyo seco	Montevideo	Uruguay	-34.8833	-56.2000	0	
3443764	Arroyo Malo	arroyo malo	Flores	Uruguay	-33.3333	-56.9333	0	
3443766	Ismael Cortinas	ismael cortinas	Flores	Uruguay	-33.9606	-57.0898	0	arroyo grande
3443767	Arroyo de la Virgen	arroyo de la virgen	Florida	Uruguay	-34.1333	-56.4000	0	
3443769	Arroyo Blanco	arroyo blanco	Rivera	Uruguay	-31.6333	-54.7910	0	
3443771	Arriera	arriera	Tacuarembó	Uruguay	-32.0333	-54.5667	0	
3443785	Argentino	argentino	Canelones	Uruguay	-34.7927	-55.4543	0	balneario argentino
3443788	Arévalo	arevalo	Cerro Largo	Uruguay	-32.6392	-55.0781	0	pueblito arevalo
3443794	Arenitas Blancas	arenitas blancas	Salto	Uruguay	-31.4161	-58.0000	0	
3443799	Arenales	arenales	Soriano	Uruguay	-33.7167	-58.2667	0	arenal,puntas del arenal
3443803	Arenal	arenal	Canelones	Uruguay	-34.4500	-55.7833	0	puntas del arenal chico
3443827	Arbolito	arbolito	Cerro Largo	Uruguay	-32.6100	-54.2120	0	
3443828	Arbolito	arbolito	Paysandú	Uruguay	-32.2163	-56.4570	0	totoral
3443834	Araújo	araujo	Paysandú	Uruguay	-32.1000	-57.8167	0	
3443847	Ansina	ansina	Paysandú	Uruguay	-31.8784	-55.4648	0	borracho,el borracho,paso del borracho,poblado del borracho,villa ansina
3443859	Andresito	andresito	Flores	Uruguay	-33.1683	-57.1285	261	
3443861	Anastasia	anastasia	Treinta y Tres	Uruguay	-33.2167	-54.3833	0	
3443880	Algorta	algorta	Río Negro	Uruguay	-32.4212	-57.3893	779	
3443889	Alejandro Gallinal	alejandro gallinal	Florida	Uruguay	-33.8167	-55.5500	0	
3443892	Aldecoa	aldecoa	Flores	Uruguay	-33.5500	-56.9000	0	
3443896	Albisu	albisu	Salto	Uruguay	-31.3841	-57.8147	544	
3443909	Aiguá	aigua	Maldonado	Uruguay	-34.2050	-54.7567	2465	pueblo de aigua
3443911	Ahogados	ahogados	Flores	Uruguay	-33.7500	-56.4667	0	
3443914	Aguirre	aguirre	Cerro Largo	Uruguay	-32.3667	-54.7667	0	
3443922	Águila	aguila	Soriano	Uruguay	-33.6000	-57.9833	0	arroyo aguila
3443923	Águila	aguila	Cerro Largo	Uruguay	-32.6667	-53.6167	0	
3443927	Aguas Dulces	aguas dulces	Rocha	Uruguay	-34.2745	-53.7821	0	agua dulce,balneario agua dulce
3443928	Aguas Corrientes	aguas corrientes	Canelones	Uruguay	-34.5219	-56.3936	1047	
3443929	Aguas Buenas	aguas buenas	Durazno	Uruguay	-32.8000	-55.8000	0	
3443936	Cordon	cordon	Montevideo	Uruguay	-34.9000	-56.1833	0	
3443939	Agraciada	agraciada	Soriano	Uruguay	-33.8098	-58.2667	586	pueblo la agraciada
3443941	Acosta	acosta	Treinta y Tres	Uruguay	-33.2449	-53.8438	0	
3443945	Achiras	achiras	Lavalleja	Uruguay	-33.5333	-54.4333	0	
3443948	Achar	achar	Tacuarembó	Uruguay	-32.4029	-56.1807	0	pueblo achar
3443952	Aceguá	acegua	Cerro Largo	Uruguay	-31.8718	-54.1635	1511	
3443957	Abrojal	abrojal	Rivera	Uruguay	-31.7500	-55.0167	0	
3444830	Xaxim	xaxim	Santa Catarina	Brasil	-26.9617	-52.5347	31918	
3444841	Xavantina	xavantina	Santa Catarina	Brasil	-27.0686	-52.3419	3653	nova xavantina
3444848	Xanxerê	xanxere	Santa Catarina	Brasil	-26.8769	-52.4042	51607	ruy barbosa,xanere
3444854	Witmarsum	witmarsum	Santa Catarina	Brasil	-26.9261	-49.7958	4255	witmarsun
3444864	Votuporanga	votuporanga	San Pablo	Brasil	-20.4228	-49.9728	100568	
3444866	Votorantim	votorantim	San Pablo	Brasil	-23.5467	-47.4378	133510	
3444876	Volta Redonda	volta redonda	Río de Janeiro	Brasil	-22.5231	-44.1042	279971	
3444909	Vitorino	vitorino	Paraná	Brasil	-26.2651	-52.7807	9706	
3444914	Vitória da Conquista	vitoria da conquista	Bahía	Brasil	-14.8661	-40.8394	396613	
3444924	Vitória	vitoria	Espírito Santo	Brasil	-20.3194	-40.3378	312656	
3444941	Vista Gaúcha	vista gaucha	Río Grande del Sur	Brasil	-27.2891	-53.7030	2783	
3444947	Vista Alegre do Prata	vista alegre do prata	Río Grande del Sur	Brasil	-28.8081	-51.7874	1590	alexandre de gusmao,augusto severo,vista alegre
3445014	Vinhedo	vinhedo	San Pablo	Brasil	-23.0297	-46.9753	76540	
3445026	Vila Velha	vila velha	Espírito Santo	Brasil	-20.3297	-40.2925	394930	
3445054	Modelo	modelo	Santa Catarina	Brasil	-26.7767	-53.0543	4080	vila modelo
3445071	Vila Flores	vila flores	Río Grande del Sur	Brasil	-28.8628	-51.5333	3646	flores
3445126	Videira	videira	Santa Catarina	Brasil	-27.0083	-51.1517	55466	perdizes
3445127	Vidal Ramos	vidal ramos	Santa Catarina	Brasil	-27.3919	-49.3558	6189	vital ramos
3445133	Viçosa	vicosa	Minas Gerais	Brasil	-20.7539	-42.8819	76430	
3445140	Vicente Dutra	vicente dutra	Río Grande del Sur	Brasil	-27.1619	-53.4053	4665	aguas do pardo,novo prado,porto do prado,prado
3445153	Viana	viana	Espírito Santo	Brasil	-20.3903	-40.4961	73423	
3445156	Viamão	viamao	Río Grande del Sur	Brasil	-30.0811	-51.0233	231996	
3445157	Viadutos	viadutos	Río Grande del Sur	Brasil	-27.5694	-52.0203	4769	viaducto
3445161	Vespasiano Corrêa	vespasiano correa	Río Grande del Sur	Brasil	-29.0675	-51.8592	1818	vespasiano correia
3445162	Vespasiano	vespasiano	Minas Gerais	Brasil	-19.6919	-43.9233	138583	
3445255	Verê	vere	Paraná	Brasil	-25.8814	-52.9078	7932	
3445299	Veranópolis	veranopolis	Río Grande del Sur	Brasil	-28.9361	-51.5494	26533	alfredo chaves
3445350	Venâncio Aires	venancio aires	Río Grande del Sur	Brasil	-29.6064	-52.1919	68763	venancia ayres,venancio ayres
3445436	Sentinela do Sul	sentinela do sul	Río Grande del Sur	Brasil	-30.6124	-51.5812	5306	itape,vasconcelos
3445446	Várzea Paulista	varzea paulista	San Pablo	Brasil	-23.2114	-46.8283	115771	
3445451	Várzea Grande	varzea grande	Mato Grosso	Brasil	-15.6467	-56.1325	300078	
3445487	Varginha	varginha	Minas Gerais	Brasil	-21.5514	-45.4303	136467	
3445578	Valinhos	valinhos	San Pablo	Brasil	-22.9706	-46.9958	132258	
3445596	Valença	valenca	Río de Janeiro	Brasil	-22.2456	-43.7003	76869	
3445597	Valença	valenca	Bahía	Brasil	-13.3703	-39.0731	97873	
3445630	Vacaria	vacaria	Río Grande del Sur	Brasil	-28.5122	-50.9339	64197	ibia e,vaccaria
3445667	Urussanga	urussanga	Santa Catarina	Brasil	-28.5178	-49.3208	20919	urucanga
3445676	Urupema	urupema	Santa Catarina	Brasil	-27.9528	-49.8731	2656	santana,santanna
3445679	Uruguaiana	uruguaiana	Río Grande del Sur	Brasil	-29.7547	-57.0883	120819	uruguayana
3445709	Urubici	urubici	Santa Catarina	Brasil	-28.0150	-49.5917	10834	urubicy,urubioly,urubuci
3445742	Unistalda	unistalda	Río Grande del Sur	Brasil	-29.0472	-55.1503	1995	
3445746	União da Vitória	uniao da vitoria	Paraná	Brasil	-26.2300	-51.0864	57913	uniao da victoria
3445764	Unaí	unai	Minas Gerais	Brasil	-16.3575	-46.9061	84930	
3445782	Umuarama	umuarama	Paraná	Brasil	-23.7664	-53.3250	123059	
3445827	Ubiretama	ubiretama	Río Grande del Sur	Brasil	-28.0461	-54.6806	1994	laranjeira,laranjeiras
3445831	Uberlândia	uberlandia	Minas Gerais	Brasil	-18.9186	-48.2772	754954	
3445839	Uberaba	uberaba	Minas Gerais	Brasil	-19.7483	-47.9319	356781	
3445847	Ubatuba	ubatuba	San Pablo	Brasil	-23.4339	-45.0711	91824	
3445859	Ubá	uba	Minas Gerais	Brasil	-21.1200	-42.9428	107423	
3445895	Turvo	turvo	Santa Catarina	Brasil	-28.9261	-49.6792	13043	
3445933	Tuparendi	tuparendi	Río Grande del Sur	Brasil	-27.7564	-54.4817	8363	boa centro,bom centro
3445938	Tupandi	tupandi	Río Grande del Sur	Brasil	-29.4764	-51.4211	5029	natal
3445939	Tupanciretã	tupancireta	Río Grande del Sur	Brasil	-29.0806	-53.8358	20005	tupaceretan,tupacireta,tuparecetan
3445942	Tupã	tupa	San Pablo	Brasil	-21.9347	-50.5136	65570	
3445947	Tunas	tunas	Río Grande del Sur	Brasil	-29.1031	-52.9561	3681	
3445972	Tucunduva	tucunduva	Río Grande del Sur	Brasil	-27.6569	-54.4403	5542	tucunduba
3445993	Tubarão	tubarao	Santa Catarina	Brasil	-28.4667	-49.0069	116725	
3446006	Trombudo Central	trombudo central	Santa Catarina	Brasil	-27.2992	-49.7903	7274	
3446009	Vale do Sol	vale do sol	Río Grande del Sur	Brasil	-29.6082	-52.6818	9897	trombudo
3446019	Triunfo	triunfo	Río Grande del Sur	Brasil	-29.9433	-51.7181	29856	bom jesus de triunfo,bom jesus do triunfo,triumfo,triumpho
3446031	David Canabarro	david canabarro	Río Grande del Sur	Brasil	-28.3888	-51.8470	4321	trinta e cinco
3446036	Trindade do Sul	trindade do sul	Río Grande del Sur	Brasil	-27.5210	-52.8950	0	trindade
3446038	Trindade	trindade	Goiás	Brasil	-16.6494	-49.4889	142431	
3446053	Treze Tílias	treze tilias	Santa Catarina	Brasil	-27.0017	-51.4064	8787	
3446056	Treze de Maio	treze de maio	Santa Catarina	Brasil	-28.5589	-49.1478	7362	13 de maio
3446057	Santo Antônio das Missões	santo antonio das missoes	Río Grande del Sur	Brasil	-28.5107	-55.2273	10300	treze de janeiro
3446059	Treviso	treviso	Santa Catarina	Brasil	-28.5156	-49.4575	3782	nova troviso
3446065	Três Rios	tres rios	Río de Janeiro	Brasil	-22.1167	-43.2092	82142	
3446077	Três Pontas	tres pontas	Minas Gerais	Brasil	-21.3667	-45.5125	56940	
3446087	Três Passos	tres passos	Río Grande del Sur	Brasil	-27.4556	-53.9319	25436	
3446098	Três Lagoas	tres lagoas	Mato Grosso del Sur	Brasil	-20.7876	-51.7034	143523	
3446130	Três de Maio	tres de maio	Río Grande del Sur	Brasil	-27.7733	-54.2400	24916	3 de maio,3 do maio,trez de maio
3446137	Três Coroas	tres coroas	Río Grande del Sur	Brasil	-29.5169	-50.7778	24420	ibicacu,mundo novo
3446138	Três Corações	tres coracoes	Minas Gerais	Brasil	-21.6969	-45.2533	80032	
3446143	Três Cachoeiras	tres cachoeiras	Río Grande del Sur	Brasil	-29.4556	-49.9244	11115	
3446173	Três Barras do Paraná	tres barras do parana	Paraná	Brasil	-25.4217	-53.1830	11165	tres barras
3446189	Três Arroios	tres arroios	Río Grande del Sur	Brasil	-27.4981	-52.1489	2591	
3446232	Tramandaí	tramandai	Río Grande del Sur	Brasil	-29.9847	-50.1336	52632	tramandahy
3446295	Torres	torres	Río Grande del Sur	Brasil	-29.3353	-49.7269	41751	
3446313	Toropi	toropi	Río Grande del Sur	Brasil	-29.4783	-54.2281	2554	toropy
3446370	Toledo	toledo	Paraná	Brasil	-24.7136	-53.7431	160701	
3446400	Tobias Barreto	tobias barreto	Sergipe	Brasil	-11.1839	-37.9983	50905	
3446419	Tiradentes do Sul	tiradentes do sul	Río Grande del Sur	Brasil	-27.3944	-54.0865	5129	tiradentes
3446445	Timóteo	timoteo	Minas Gerais	Brasil	-19.5811	-42.6495	81579	
3446472	Timbé do Sul	timbe do sul	Santa Catarina	Brasil	-28.8316	-49.8458	5386	timbe
3446500	Tijucas	tijucas	Santa Catarina	Brasil	-27.2414	-48.6336	51592	
3446556	Teutônia	teutonia	Río Grande del Sur	Brasil	-29.4481	-51.8064	32797	
3446591	Terra de Areia	terra de areia	Río Grande del Sur	Brasil	-29.5853	-50.0708	11315	
3446606	Teresópolis	teresopolis	Río de Janeiro	Brasil	-22.4167	-42.9782	176735	
3446612	Vera Cruz	vera cruz	Río Grande del Sur	Brasil	-29.7167	-52.5032	26710	teresa,villa thereza
3446621	Teófilo Otoni	teofilo otoni	Minas Gerais	Brasil	-17.8575	-41.5053	142851	
3446634	Tenente Portela	tenente portela	Río Grande del Sur	Brasil	-27.3711	-53.7583	14497	
3446652	Telêmaco Borba	telemaco borba	Paraná	Brasil	-24.3239	-50.6156	79792	
3446674	Tavares	tavares	Río Grande del Sur	Brasil	-31.2872	-51.0936	5212	
3446682	Taubaté	taubate	San Pablo	Brasil	-23.0264	-45.5553	322397	
3446692	Tatuí	tatui	San Pablo	Brasil	-23.3556	-47.8569	129130	
3446753	Taquaritinga	taquaritinga	San Pablo	Brasil	-21.4061	-48.5047	57364	
3446783	Taquari	taquari	Río Grande del Sur	Brasil	-29.7997	-51.8644	25198	taquary
3446831	Taquaruçu do Sul	taquarucu do sul	Río Grande del Sur	Brasil	-27.3999	-53.4675	3119	taquaracu
3446847	Taquara	taquara	Río Grande del Sur	Brasil	-29.6506	-50.7806	57584	
3446880	Tapes	tapes	Río Grande del Sur	Brasil	-30.6733	-51.3958	14695	porto de tapes
3446904	Tapera	tapera	Río Grande del Sur	Brasil	-28.6261	-52.8700	10592	onhapora
3446922	Tapejara	tapejara	Río Grande del Sur	Brasil	-28.0681	-52.0139	24557	teixeira
3446977	Tangará	tangara	Santa Catarina	Brasil	-27.1047	-51.2472	8143	rio bonita,rio bonito
3446980	Tamoios	tamoios	Río de Janeiro	Brasil	-22.7167	-42.0311	70962	
3447063	Taió	taio	Santa Catarina	Brasil	-27.1164	-49.9981	18310	tayo
3447186	Taboão da Serra	taboao da serra	San Pablo	Brasil	-23.6261	-46.7917	273542	
3447210	Tabaí	tabai	Río Grande del Sur	Brasil	-29.6431	-51.6822	4461	sao joaquim,sao joaquim do catupi
3447212	Suzano	suzano	San Pablo	Brasil	-23.5425	-46.3108	320261	
3447259	Sumaré	sumare	San Pablo	Brasil	-22.8219	-47.2669	279545	
3447262	Sulina	sulina	Paraná	Brasil	-25.7019	-52.7222	3440	
3447399	Sorocaba	sorocaba	San Pablo	Brasil	-23.5017	-47.4581	762172	
3447409	Sombrio	sombrio	Santa Catarina	Brasil	-29.1139	-49.6167	29991	
3447423	Soledade	soledade	Río Grande del Sur	Brasil	-28.8183	-52.5103	29991	
3447466	Sobradinho	sobradinho	Río Grande del Sur	Brasil	-29.4214	-53.0286	14226	
3447472	Sobradinho	sobradinho		Brasil	-15.6471	-47.7931	72273	
3447545	Sinimbu	sinimbu	Río Grande del Sur	Brasil	-29.5386	-52.5217	8578	
3447575	Silveira Martins	silveira martins	Río Grande del Sur	Brasil	-29.6425	-53.5856	2028	
3447598	Siderópolis	sideropolis	Santa Catarina	Brasil	-28.5978	-49.4244	13714	nova beluno,novo bellamo
3447624	Sete Lagoas	sete lagoas	Minas Gerais	Brasil	-19.4658	-44.2467	238909	
3447630	Sete de Setembro	sete de setembro	Río Grande del Sur	Brasil	-28.1311	-54.4633	1830	
3447651	Sertãozinho	sertaozinho	San Pablo	Brasil	-21.1378	-47.9903	126887	
3447654	Sertão Santana	sertao santana	Río Grande del Sur	Brasil	-30.4603	-51.6033	5863	
3447656	Sertão	sertao	Río Grande del Sur	Brasil	-27.9797	-52.2597	5541	
3447690	Serrinha	serrinha	Bahía	Brasil	-11.6642	-39.0075	80435	
3447779	Serra	serra	Espírito Santo	Brasil	-20.1286	-40.3078	520653	
3447785	Seropédica	seropedica	Río de Janeiro	Brasil	-22.7439	-43.7075	84737	
3447790	Sério	serio	Río Grande del Sur	Brasil	-29.3833	-52.2686	1941	
3447812	Serafina Corrêa	serafina correa	Río Grande del Sur	Brasil	-28.7117	-51.9350	16961	serafim correia,serafina correia,serafina torrein
3447839	Senhor do Bonfim	senhor do bonfim	Bahía	Brasil	-10.4614	-40.1894	79424	
3447854	Senador Canedo	senador canedo	Goiás	Brasil	-16.7081	-49.0931	175042	
3447865	Selbach	selbach	Río Grande del Sur	Brasil	-28.6286	-52.9525	5107	
3447879	Foz do Jordão	foz do jordao	Paraná	Brasil	-25.7371	-52.1184	4926	segredo
3447883	Sede Nova	sede nova	Río Grande del Sur	Brasil	-27.6347	-53.9456	2704	
3447909	Seberi	seberi	Río Grande del Sur	Brasil	-27.4781	-53.4025	10713	fortaleza
3447927	Seara	seara	Santa Catarina	Brasil	-27.1494	-52.3106	18620	
3447952	Saudades	saudades	Santa Catarina	Brasil	-26.9242	-53.0031	10265	
3447997	Sarandi	sarandi	Río Grande del Sur	Brasil	-27.9439	-52.9231	24763	colonia sarandy
3447998	Sarandi	sarandi	Paraná	Brasil	-23.4436	-51.8739	118455	
3448011	Saquarema	saquarema	Río de Janeiro	Brasil	-22.8989	-42.4699	90583	
3448031	Sapucaia do Sul	sapucaia do sul	Río Grande del Sur	Brasil	-29.8178	-51.1455	132107	acapucai,guianuba,sapucaia
3448063	Sapiranga	sapiranga	Río Grande del Sur	Brasil	-29.6381	-51.0069	75613	sapyranga
3448136	São Vicente	sao vicente	San Pablo	Brasil	-23.9631	-46.3919	338326	
3448153	São Vendelino	sao vendelino	Río Grande del Sur	Brasil	-29.3689	-51.3769	2251	sao verdolino
3448156	São Valentim do Sul	sao valentim do sul	Río Grande del Sur	Brasil	-29.0510	-51.7679	2207	sao valentim
3448157	São Valentim	sao valentim	Río Grande del Sur	Brasil	-27.5583	-52.5236	3264	toldo erechim,toldo erequim
3448207	São Sepé	sao sepe	Río Grande del Sur	Brasil	-30.1606	-53.5653	17019	
3448221	São Sebastião do Paraíso	sao sebastiao do paraiso	Minas Gerais	Brasil	-20.9169	-46.9914	71796	
3448227	São Sebastião do Caí	sao sebastiao do cai	Río Grande del Sur	Brasil	-29.5867	-51.3756	24428	cai,sao sebastiao do cahy
3448257	São Sebastião	sao sebastiao	San Pablo	Brasil	-23.7600	-45.4097	81595	
3448300	São Roque	sao roque	San Pablo	Brasil	-23.5292	-47.1353	79484	
3448332	São Pedro do Sul	sao pedro do sul	Río Grande del Sur	Brasil	-29.6206	-54.1789	15577	san pedro,sao pedro
3448343	Dom Pedro de Alcântara	dom pedro de alcantara	Río Grande del Sur	Brasil	-29.3694	-49.8497	2562	sao pedro
3448351	São Pedro da Aldeia	sao pedro da aldeia	Río de Janeiro	Brasil	-22.8392	-42.1028	110677	
3448439	São Paulo	sao paulo	San Pablo	Brasil	-23.5475	-46.6361	12400232	
3448450	São Nicolau	sao nicolau	Río Grande del Sur	Brasil	-28.1825	-55.2672	5118	sao nicolao
3448453	São Miguel do Iguaçu	sao miguel do iguacu	Paraná	Brasil	-25.3481	-54.2378	27576	gaucha
3448454	São Miguel d'Oeste	sao miguel d oeste	Santa Catarina	Brasil	-26.7253	-53.5181	44330	
3448457	São Miguel das Missões	sao miguel das missoes	Río Grande del Sur	Brasil	-28.5628	-54.5542	7056	sao miguel
3448519	São Mateus	sao mateus	Espírito Santo	Brasil	-18.7201	-39.8589	134423	
3448524	São Martinho da Serra	sao martinho da serra	Río Grande del Sur	Brasil	-29.5336	-53.8543	2860	sao martinho
3448525	São Martinho	sao martinho	Río Grande del Sur	Brasil	-27.7072	-53.9686	5481	
3448533	São Marcos	sao marcos	Río Grande del Sur	Brasil	-28.9711	-51.0681	21084	sao marecas
3448552	São Luiz Gonzaga	sao luiz gonzaga	Río Grande del Sur	Brasil	-28.4083	-54.9608	33293	sao luiz
3448596	São Lourenço do Sul	sao lourenco do sul	Río Grande del Sur	Brasil	-31.3653	-51.9783	43540	sao lourenco
3448597	São Lourenço do Oeste	sao lourenco do oeste	Santa Catarina	Brasil	-26.3592	-52.8511	24791	sao lourenco
3448622	São Leopoldo	sao leopoldo	Río Grande del Sur	Brasil	-29.7603	-51.1472	209229	
3448632	São José dos Pinhais	sao jose dos pinhais	Paraná	Brasil	-25.5302	-49.2084	349880	
3448636	São José dos Campos	sao jose dos campos	San Pablo	Brasil	-23.1794	-45.8869	727078	
3448639	São José do Rio Preto	sao jose do rio preto	San Pablo	Brasil	-20.8197	-49.3794	480393	
3448640	São José do Rio Pardo	sao jose do rio pardo	San Pablo	Brasil	-21.5956	-46.8886	55124	
3448651	São José do Ouro	sao jose do ouro	Río Grande del Sur	Brasil	-27.7694	-51.5944	6834	vazulmiro dutra
3448652	São José do Norte	sao jose do norte	Río Grande del Sur	Brasil	-32.0147	-52.0417	27721	
3448659	São José do Inhacorá	sao jose do inhacora	Río Grande del Sur	Brasil	-27.7247	-54.1292	2406	sao jose
3448660	São José do Hortêncio	sao jose do hortencio	Río Grande del Sur	Brasil	-29.5306	-51.2481	4447	sao jose
3448663	São José do Herval	sao jose do herval	Río Grande del Sur	Brasil	-29.0442	-52.2953	1902	
3448665	São José do Cerrito	sao jose do cerrito	Santa Catarina	Brasil	-27.6631	-50.5800	8708	caru,cerrito,sao jose do serrito
3448667	São José do Cedro	sao jose do cedro	Santa Catarina	Brasil	-26.4550	-53.4942	14167	
3448742	São José	sao jose	Santa Catarina	Brasil	-28.2134	-49.1638	200000	
3448743	São José das Missões	sao jose das missoes	Río Grande del Sur	Brasil	-27.7773	-53.1171	2362	sao jose
3448744	São José	sao jose	Santa Catarina	Brasil	-27.6153	-48.6275	295658	
3448813	São Jorge d'Oeste	sao jorge d oeste	Paraná	Brasil	-25.7056	-52.9183	9378	
3448817	São Jorge	sao jorge	Río Grande del Sur	Brasil	-28.5006	-51.7036	2912	
3448828	São Joaquim	sao joaquim	Santa Catarina	Brasil	-28.2939	-49.9317	27139	sao joaquim da costa da serra
3448877	São João de Meriti	sao joao de meriti	Río de Janeiro	Brasil	-22.8039	-43.3722	466536	
3448879	São João del Rei	sao joao del rei	Minas Gerais	Brasil	-21.1356	-44.2617	94468	
3448885	São João da Urtiga	sao joao da urtiga	Río Grande del Sur	Brasil	-27.8203	-51.8275	4461	sao joao
3448902	São João da Boa Vista	sao joao da boa vista	San Pablo	Brasil	-21.9692	-46.7981	91771	
3448976	São João do Oeste	sao joao do oeste	Santa Catarina	Brasil	-27.0990	-53.5920	6295	sao joao
3448980	São João	sao joao	Paraná	Brasil	-25.8278	-52.7253	10181	
3449045	São Jerônimo	sao jeronimo	Río Grande del Sur	Brasil	-29.9592	-51.7222	24412	sao jeronymo
3449072	São Gonçalo	sao goncalo	Río de Janeiro	Brasil	-22.8269	-43.0539	285439	
3449099	São Gabriel	sao gabriel	Río Grande del Sur	Brasil	-30.3364	-54.3200	58487	
3449112	São Francisco do Sul	sao francisco do sul	Santa Catarina	Brasil	-26.2433	-48.6381	52674	san francisco del sur
3449121	São Francisco de Paula	sao francisco de paula	Río Grande del Sur	Brasil	-29.4481	-50.5836	21893	sao francisca da paulo
3449124	São Francisco de Assis	sao francisco de assis	Río Grande del Sur	Brasil	-29.5503	-55.1311	18205	
3449176	São Francisco	sao francisco	Minas Gerais	Brasil	-15.9486	-44.8644	56477	
3449218	São Domingos do Sul	sao domingos do sul	Río Grande del Sur	Brasil	-28.5308	-51.8878	2754	quatipi,sao domingos
3449273	São Domingos	sao domingos	Santa Catarina	Brasil	-26.5581	-52.5317	9226	
3449310	São Cristóvão	sao cristovao	Sergipe	Brasil	-11.0147	-37.2064	101213	
3449316	São Carlos	sao carlos	Santa Catarina	Brasil	-27.0775	-53.0039	10282	
3449319	São Carlos	sao carlos	San Pablo	Brasil	-22.0175	-47.8908	266427	
3449324	São Caetano do Sul	sao caetano do sul	San Pablo	Brasil	-23.6231	-46.5511	172693	
3449340	São Borja	sao borja	Río Grande del Sur	Brasil	-28.6606	-56.0044	60019	
3449342	São Bonifácio	sao bonifacio	Santa Catarina	Brasil	-27.9014	-48.9292	2946	
3449344	São Bernardo do Campo	sao bernardo do campo	San Pablo	Brasil	-23.6939	-46.5650	840499	
3449350	São Bento do Sul	sao bento do sul	Santa Catarina	Brasil	-26.2503	-49.3786	83277	
3449433	Santos	santos	San Pablo	Brasil	-23.9608	-46.3336	418608	
3449467	Santo Estêvão	santo estevao	Bahía	Brasil	-12.4303	-39.2514	52276	
3449475	Santo Cristo	santo cristo	Río Grande del Sur	Brasil	-27.8239	-54.6628	15320	santo christo
3449476	Santo Augusto	santo augusto	Río Grande del Sur	Brasil	-27.8508	-53.7772	13848	
3449479	Santo Antônio do Sudoeste	santo antonio do sudoeste	Paraná	Brasil	-26.0736	-53.7253	28673	san antonio,santo antonio
3449521	Santo Antônio de Jesus	santo antonio de jesus	Bahía	Brasil	-12.9689	-39.2614	109791	
3449614	Santo Antônio da Patrulha	santo antonio da patrulha	Río Grande del Sur	Brasil	-29.8175	-50.5197	42947	santa antonio da patrulha
3449696	Santo Ângelo	santo angelo	Río Grande del Sur	Brasil	-28.2992	-54.2631	77568	
3449701	Santo André	santo andre	San Pablo	Brasil	-23.6639	-46.5383	662373	
3449711	Santo Amaro da Imperatriz	santo amaro da imperatriz	Santa Catarina	Brasil	-27.6881	-48.7786	27272	cambirela,santo amaro,santo amaro do cubatao
3449720	Santo Amaro	santo amaro	Bahía	Brasil	-12.5467	-38.7119	60131	
3449741	Santiago	santiago	Río Grande del Sur	Brasil	-29.1917	-54.8672	48938	santiago do boqueirao
3449747	Santa Vitória do Palmar	santa vitoria do palmar	Río Grande del Sur	Brasil	-33.5189	-53.3681	29483	santa victoria,santa victoria do palmar
3449775	Santa Tereza	santa tereza	Río Grande del Sur	Brasil	-29.1689	-51.7353	1505	aratinga,santa theresa
3449777	Santa Tereza do Oeste	santa tereza do oeste	Paraná	Brasil	-25.0531	-53.6171	13174	santa teresa,santa tereza
3449822	Santa Rosa	santa rosa	Río Grande del Sur	Brasil	-27.8708	-54.4814	77519	
3449884	Nova Santa Rita	nova santa rita	Río Grande del Sur	Brasil	-29.8522	-51.2770	29024	berto cirio,santa rita
3449936	Sant'Ana do Livramento	sant ana do livramento	Río Grande del Sur	Brasil	-30.8908	-55.5328	76321	livramento,santana do livramento
3449948	Santana de Parnaíba	santana de parnaiba	San Pablo	Brasil	-23.4442	-46.9178	163787	
3449954	Santana da Boa Vista	santana da boa vista	Río Grande del Sur	Brasil	-30.8719	-53.1153	7024	sant anna da boa vista
3450060	Santa Maria do Herval	santa maria do herval	Río Grande del Sur	Brasil	-29.4981	-50.9928	6340	
3450083	Santa Maria	santa maria	Río Grande del Sur	Brasil	-29.6842	-53.8069	271735	santa maria da boca do monte
3450144	Santa Luzia	santa luzia	Minas Gerais	Brasil	-19.7697	-43.8514	219132	
3450188	Santa Isabel	santa isabel	San Pablo	Brasil	-23.3156	-46.2214	53174	
3450213	Santa Helena	santa helena	Paraná	Brasil	-24.8603	-54.3328	26767	porto santa helena,santa elena
3450269	Santa Cruz do Sul	santa cruz do sul	Río Grande del Sur	Brasil	-29.7175	-52.4258	138270	santa cruz
3450357	Santa Clara do Sul	santa clara do sul	Río Grande del Sur	Brasil	-29.4689	-52.0875	6887	inhuvera,santa clara
3450375	Santa Cecília do Sul	santa cecilia do sul	Río Grande del Sur	Brasil	-28.1611	-51.9311	1674	
3450376	Santa Cecília	santa cecilia	Santa Catarina	Brasil	-26.9608	-50.4269	15546	
3450401	Santa Bárbara do Sul	santa barbara do sul	Río Grande del Sur	Brasil	-28.3583	-53.2472	8122	amambera,blau nunes,santa barbara
3450404	Santa Bárbara d'Oeste	santa barbara d oeste	San Pablo	Brasil	-22.7536	-47.4136	189456	
3450486	Sangão	sangao	Santa Catarina	Brasil	-28.6378	-49.1292	12882	
3450496	Sananduva	sananduva	Río Grande del Sur	Brasil	-27.9497	-51.8067	16328	savanduva
3450554	Salvador	salvador	Bahía	Brasil	-12.9756	-38.4910	2711840	salvador de bahia
3450590	Salto Veloso	salto veloso	Santa Catarina	Brasil	-26.9065	-51.4063	4390	salto
3450594	Salto	salto	San Pablo	Brasil	-23.2008	-47.2869	141111	
3450684	Senador Salgado Filho	senador salgado filho	Río Grande del Sur	Brasil	-28.0265	-54.5441	2673	salgado filho
3450685	Salgado Filho	salgado filho	Paraná	Brasil	-26.1703	-53.3614	4075	
3450724	Saldanha Marinho	saldanha marinho	Río Grande del Sur	Brasil	-28.3933	-53.0947	2575	
3450817	Sabará	sabara	Minas Gerais	Brasil	-19.8864	-43.8067	129380	
3450873	Rosário do Sul	rosario do sul	Río Grande del Sur	Brasil	-30.2583	-54.9142	39314	rosario
3450901	Roque Gonzales	roque gonzales	Río Grande del Sur	Brasil	-28.1314	-55.0256	6576	roque gonzalez
3450909	Rondonópolis	rondonopolis	Mato Grosso	Brasil	-16.4708	-54.6356	263708	
3450917	Rondinha	rondinha	Río Grande del Sur	Brasil	-27.8281	-52.9097	4991	
3450920	Ronda Alta	ronda alta	Río Grande del Sur	Brasil	-27.7667	-52.8019	9777	
3450950	Romelândia	romelandia	Santa Catarina	Brasil	-26.6761	-53.3144	4823	
3450963	Rolante	rolante	Río Grande del Sur	Brasil	-29.6506	-50.5758	21453	
3450964	Rolândia	rolandia	Paraná	Brasil	-23.3097	-51.3692	75818	
3450965	Rolador	rolador	Río Grande del Sur	Brasil	-28.2567	-54.8161	2291	
3450980	Rodeio Bonito	rodeio bonito	Río Grande del Sur	Brasil	-27.4706	-53.1689	6654	
3451017	Roca Sales	roca sales	Río Grande del Sur	Brasil	-29.2842	-51.8675	10418	rocca salles
3451044	Riozinho	riozinho	Río Grande del Sur	Brasil	-29.6411	-50.4525	4473	riosinho
3451055	Rio Verde	rio verde	Goiás	Brasil	-17.7981	-50.9281	241494	
3451070	Rio Rufino	rio rufino	Santa Catarina	Brasil	-27.8606	-49.7792	2397	rufino
3451102	Rio Pardo	rio pardo	Río Grande del Sur	Brasil	-29.9897	-52.3781	34654	poaca
3451138	Rio Grande	rio grande	Río Grande del Sur	Brasil	-32.0350	-52.0986	198935	rio grande do sul,san pedro do rio grande,sao pedro do rio grande do sul
3451144	Rio Fortuna	rio fortuna	Santa Catarina	Brasil	-28.1311	-49.1053	4847	
3451152	Rio do Sul	rio do sul	Santa Catarina	Brasil	-27.2142	-49.6431	72006	itajahy do sul,rio sul
3451158	Rio dos Índios	rio dos indios	Río Grande del Sur	Brasil	-27.3003	-52.8408	2835	
3451179	Rio do Oeste	rio do oeste	Santa Catarina	Brasil	-27.1925	-49.7967	7747	adolpho condor,barra das pombas
3451182	Rio do Campo	rio do campo	Santa Catarina	Brasil	-26.9489	-50.1414	6452	
3451190	Rio de Janeiro	rio de janeiro	Río de Janeiro	Brasil	-22.9064	-43.1822	6747815	
3451205	Rio das Ostras	rio das ostras	Río de Janeiro	Brasil	-22.5269	-41.9450	168099	
3451211	Rio das Antas	rio das antas	Santa Catarina	Brasil	-26.8986	-51.0744	6253	
3451234	Rio Claro	rio claro	San Pablo	Brasil	-22.4114	-47.5614	201418	
3451257	Rio Bonito do Iguaçu	rio bonito do iguacu	Paraná	Brasil	-25.4912	-52.5262	13929	rio bonito,rio branco
3451261	Rio Bonito	rio bonito	Río de Janeiro	Brasil	-22.7086	-42.6097	59113	
3451277	Novo Cabrais	novo cabrais	Río Grande del Sur	Brasil	-29.7353	-52.9502	3568	rincao dos cabrais
3451328	Ribeirão Preto	ribeirao preto	San Pablo	Brasil	-21.1775	-47.8103	698642	
3451329	Ribeirão Pires	ribeirao pires	San Pablo	Brasil	-23.7106	-46.4133	115559	
3451331	Salete	salete	Santa Catarina	Brasil	-26.9790	-50.0052	0	ribeirao grande
3451353	Ribeirão das Neves	ribeirao das neves	Minas Gerais	Brasil	-19.7669	-44.0867	346971	
3451383	Ribeira do Pombal	ribeira do pombal	Bahía	Brasil	-10.8344	-38.5358	53956	
3451632	Restinga Sêca	restinga seca	Río Grande del Sur	Brasil	-29.8133	-53.3750	14939	restinga secca
3451662	Reserva do Iguaçu	reserva do iguacu	Paraná	Brasil	-25.8368	-52.0274	6553	pinheiro,reserva
3451668	Resende	resende	Río de Janeiro	Brasil	-22.4689	-44.4467	137697	
3451676	Renascença	renascenca	Paraná	Brasil	-26.1581	-52.9689	6845	renascensa,vargem bonita
3451692	Relvado	relvado	Río Grande del Sur	Brasil	-29.1114	-52.0717	1796	
3451704	Registro	registro	San Pablo	Brasil	-24.4875	-47.8436	56393	
3451738	Redentora	redentora	Río Grande del Sur	Brasil	-27.6644	-53.6378	9738	redencao
3451783	Realeza	realeza	Paraná	Brasil	-25.7689	-53.5325	16950	
3451833	Rancho Queimado	rancho queimado	Santa Catarina	Brasil	-27.6725	-49.0217	3279	rancho quemado
3451875	Nova Ramada	nova ramada	Río Grande del Sur	Brasil	-28.0660	-53.6969	2163	fachinal,ramada
3451942	Quinze de Novembro	quinze de novembro	Río Grande del Sur	Brasil	-28.7483	-53.0936	3910	15 de novembro,colonia 15 de novembro
3452012	Quilombo	quilombo	Santa Catarina	Brasil	-26.7261	-52.7206	11022	
3452033	Quevedos	quevedos	Río Grande del Sur	Brasil	-29.3525	-54.0717	2507	
3452073	Queimados	queimados	Río de Janeiro	Brasil	-22.7161	-43.5553	149093	
3452138	Quatro Irmãos	quatro irmaos	Río Grande del Sur	Brasil	-27.8283	-52.4142	1552	
3452179	Quaraí	quarai	Río Grande del Sur	Brasil	-30.3875	-56.4514	22607	quarahy
3452191	Putinga	putinga	Río Grande del Sur	Brasil	-29.0019	-52.1542	3747	
3452226	Protásio Alves	protasio alves	Río Grande del Sur	Brasil	-28.7572	-51.4728	2025	
3452241	Progresso	progresso	Río Grande del Sur	Brasil	-29.2442	-52.3122	5340	
3452324	Presidente Prudente	presidente prudente	San Pablo	Brasil	-22.1256	-51.3889	234706	
3452330	Presidente Getúlio	presidente getulio	Santa Catarina	Brasil	-27.0506	-49.6228	20010	getulio vargas
3452457	São Martinho	sao martinho	Santa Catarina	Brasil	-28.1647	-48.9794	3405	sao martinho do capivaras
3452463	Praia Grande	praia grande	Santa Catarina	Brasil	-29.1967	-49.9503	8270	
3452465	Praia Grande	praia grande	San Pablo	Brasil	-24.0058	-46.4028	367400	
3452502	Pouso Redondo	pouso redondo	Santa Catarina	Brasil	-27.2581	-49.9339	17123	pousso redondo
3452503	Pouso Novo	pouso novo	Río Grande del Sur	Brasil	-29.1708	-52.2075	1739	
3452525	Pouso Alegre	pouso alegre	Minas Gerais	Brasil	-22.2300	-45.9364	162133	
3452608	Porto Xavier	porto xavier	Río Grande del Sur	Brasil	-27.9056	-55.1375	9938	cerro pelado
3452609	Porto Vitória	porto vitoria	Paraná	Brasil	-26.1611	-51.2317	3562	
3452623	Porto União	porto uniao	Santa Catarina	Brasil	-26.2381	-51.0783	35543	porto do uniao,porto unicao,uniao
3452640	Porto Seguro	porto seguro	Bahía	Brasil	-16.4497	-39.0647	182630	
3452711	Porto Nacional	porto nacional	Tocantins	Brasil	-10.7081	-48.4172	53316	
3452721	Porto Mauá	porto maua	Río Grande del Sur	Brasil	-27.5753	-54.6681	2142	maua
3452734	Porto Lucena	porto lucena	Río Grande del Sur	Brasil	-27.8561	-55.0164	4360	puerto lucena
3452775	Porto Ferreira	porto ferreira	San Pablo	Brasil	-21.8539	-47.4792	56504	
3452779	Porto Feliz	porto feliz	San Pablo	Brasil	-23.2147	-47.5239	53402	
3452925	Porto Alegre	porto alegre	Río Grande del Sur	Brasil	-30.0328	-51.2302	1488252	porto de sao francisco dos casaes,puerto alegre
3452982	Portão	portao	Río Grande del Sur	Brasil	-29.7017	-51.2419	34071	
3453059	Ponte Serrada	ponte serrada	Santa Catarina	Brasil	-26.8717	-52.0158	10649	ponte serrado
3453078	Ponte Nova	ponte nova	Minas Gerais	Brasil	-20.4164	-42.9086	57776	
3453115	Ponte Alta do Norte	ponte alta do norte	Santa Catarina	Brasil	-27.1583	-50.4644	3210	ponte alta,ponte alta de cima,ponte alto de cima
3453130	Ponte Alta	ponte alta	Santa Catarina	Brasil	-27.4842	-50.3803	4437	pontes altas
3453150	Ponta Porã	ponta pora	Mato Grosso del Sur	Brasil	-22.5361	-55.7256	98598	punta pora
3453186	Ponta Grossa	ponta grossa	Paraná	Brasil	-25.0950	-50.1619	292177	
3453303	Poços de Caldas	pocos de caldas	Minas Gerais	Brasil	-21.7878	-46.5614	172339	
3453353	Poço das Antas	poco das antas	Río Grande del Sur	Brasil	-29.4494	-51.6708	2171	poco d antas,poco dos antas
3453406	Poá	poa	San Pablo	Brasil	-23.5281	-46.3447	103765	
3453415	Planalto	planalto	Río Grande del Sur	Brasil	-27.3289	-53.0586	10406	
3453420	Planaltina	planaltina	Goiás	Brasil	-15.4528	-47.6142	112304	
3453515	Piratuba	piratuba	Santa Catarina	Brasil	-27.4197	-51.7719	5769	rio do peixe
3453524	Piratini	piratini	Río Grande del Sur	Brasil	-31.4481	-53.1042	17504	piratiny
3453535	Piraquara	piraquara	Paraná	Brasil	-25.4423	-49.0680	118730	
3453546	Pirapora	pirapora	Minas Gerais	Brasil	-17.3450	-44.9419	56640	
3453549	Pirapó	pirapo	Río Grande del Sur	Brasil	-28.0447	-55.1989	2260	
3453639	Pirassununga	pirassununga	San Pablo	Brasil	-21.9961	-47.4258	76877	
3453643	Piracicaba	piracicaba	San Pablo	Brasil	-22.7253	-47.6492	440835	
3453700	Pinto Bandeira	pinto bandeira	Río Grande del Sur	Brasil	-29.0972	-51.4506	2723	
3453733	Pinheiro	pinheiro	Río Grande del Sur	Brasil	-29.7922	-52.7406	1511	pinheiros
3453739	Pinheiro Preto	pinheiro preto	Santa Catarina	Brasil	-27.0506	-51.2308	3473	
3453741	Pinheiro Machado	pinheiro machado	Río Grande del Sur	Brasil	-31.5783	-53.3811	11214	cacimbinhas
3453777	Pinhão	pinhao	Paraná	Brasil	-25.6956	-51.6597	32559	
3453782	Pinhalzinho	pinhalzinho	Santa Catarina	Brasil	-26.8481	-52.9919	21972	
3453793	Pinhal Grande	pinhal grande	Río Grande del Sur	Brasil	-29.3461	-53.3067	3805	
3453794	Pinhal da Serra	pinhal da serra	Río Grande del Sur	Brasil	-27.8750	-51.1722	2248	pinhal
3453802	Balneário Pinhal	balneario pinhal	Río Grande del Sur	Brasil	-30.2588	-50.2387	14955	pinhal
3453837	Pindamonhangaba	pindamonhangaba	San Pablo	Brasil	-22.9239	-45.4617	172681	
3453926	Piedade	piedade	San Pablo	Brasil	-23.7119	-47.4278	55542	
3453956	Nova Hartz	nova hartz	Río Grande del Sur	Brasil	-29.5843	-50.9028	20088	picada hartz
3454031	Petrópolis	petropolis	Río de Janeiro	Brasil	-22.5050	-43.1786	294926	
3454048	Pescaria Brava	pescaria brava	Santa Catarina	Brasil	-28.3743	-48.8828	10190	
3454061	Peruíbe	peruibe	San Pablo	Brasil	-24.3200	-46.9983	68352	
3454070	Pérola d'Oeste	perola d oeste	Paraná	Brasil	-25.8250	-53.7405	6221	perola do oeste
3454231	Penedo	penedo	Alagoas	Brasil	-10.2903	-36.5864	60189	
3454235	Penápolis	penapolis	San Pablo	Brasil	-21.4197	-50.0775	61679	
3454244	Pelotas	pelotas	Río Grande del Sur	Brasil	-31.7700	-52.3410	336150	sao francisco de paula
3454255	Pejuçara	pejucara	Río Grande del Sur	Brasil	-28.4233	-53.6558	3745	morotim,rio branco
3454358	Pedro Leopoldo	pedro leopoldo	Minas Gerais	Brasil	-19.6181	-44.0431	62580	
3454419	Pedras Grandes	pedras grandes	Santa Catarina	Brasil	-28.4358	-49.1850	4245	
3454426	Pedras Altas	pedras altas	Río Grande del Sur	Brasil	-31.7167	-53.5878	2061	
3454642	Paverama	paverama	Río Grande del Sur	Brasil	-29.5517	-51.7303	7978	concordia
3454669	Paulo Lopes	paulo lopes	Santa Catarina	Brasil	-27.9617	-48.6836	9063	
3454675	Paulo Bento	paulo bento	Río Grande del Sur	Brasil	-27.7019	-52.4217	2144	
3454690	Paulínia	paulinia	San Pablo	Brasil	-22.7611	-47.1542	110537	
3454701	Paula Freitas	paula freitas	Paraná	Brasil	-26.2083	-50.9381	5666	paulo freitas
3454763	Patrocínio	patrocinio	Minas Gerais	Brasil	-18.9439	-46.9925	91449	
3454783	Patos de Minas	patos de minas	Minas Gerais	Brasil	-18.5789	-46.5181	159235	
3454818	Pato Branco	pato branco	Paraná	Brasil	-26.2286	-52.6706	84779	
3454847	Passos	passos	Minas Gerais	Brasil	-20.7189	-46.6097	116951	
3454857	Passo Fundo	passo fundo	Río Grande del Sur	Brasil	-28.2628	-52.4067	214811	
3454859	Passo do Sobrado	passo do sobrado	Río Grande del Sur	Brasil	-29.7481	-52.2747	6025	
3454860	São João do Sul	sao joao do sul	Santa Catarina	Brasil	-29.2233	-49.8100	8668	passo do certao,passo sertao
3454865	Alvorada	alvorada	Río Grande del Sur	Brasil	-30.0002	-51.0763	187315	passo do feijo
3454954	Parobé	parobe	Río Grande del Sur	Brasil	-29.6286	-50.8347	52058	
3454996	Pareci Novo	pareci novo	Río Grande del Sur	Brasil	-29.6383	-51.3975	4319	parecy
3455047	Paranoá	paranoa		Brasil	-15.7755	-47.7812	63923	
3455051	Paranavaí	paranavai	Paraná	Brasil	-23.0731	-52.4653	95525	
3455070	Paranaguá	paranagua	Paraná	Brasil	-25.5163	-48.5254	150104	
3455093	Paraíso do Sul	paraiso do sul	Río Grande del Sur	Brasil	-29.6686	-53.1489	6519	marupiara,paraiso,paraizo
3455111	Paraíso	paraiso	Santa Catarina	Brasil	-26.6139	-53.6719	4267	
3455142	Paraí	parai	Río Grande del Sur	Brasil	-28.5967	-51.7909	7194	pirai,pirat
3455161	Pará de Minas	para de minas	Minas Gerais	Brasil	-19.8603	-44.6083	97139	
3455168	Paracatu	paracatu	Minas Gerais	Brasil	-17.2222	-46.8747	94023	
3455222	Pantano Grande	pantano grande	Río Grande del Sur	Brasil	-30.1914	-52.3736	10212	
3455281	Panambi	panambi	Río Grande del Sur	Brasil	-28.2925	-53.5017	44128	pindorama,tabapira
3455304	Palmitos	palmitos	Santa Catarina	Brasil	-27.0675	-53.1611	15626	
3455309	Palmitinho	palmitinho	Río Grande del Sur	Brasil	-27.3550	-53.5550	7839	palmitinhos,palmitos
3455416	Palmeira das Missões	palmeira das missoes	Río Grande del Sur	Brasil	-27.8994	-53.3136	33216	palmeira
3455424	Palmeira	palmeira	Santa Catarina	Brasil	-27.5828	-50.1594	2561	
3455459	Palmas	palmas	Paraná	Brasil	-26.4842	-51.9906	51755	
3455461	Palmares do Sul	palmares do sul	Río Grande del Sur	Brasil	-30.2578	-50.5097	11330	emilio meier,emilio meyer,juruma,palmares
3455463	Brunópolis	brunopolis	Santa Catarina	Brasil	-27.3109	-50.8387	2489	palmares
3455478	Palhoça	palhoca	Santa Catarina	Brasil	-27.6453	-48.6678	222598	
3455538	Painel	painel	Santa Catarina	Brasil	-27.9289	-50.1050	2215	
3455545	Paim Filho	paim filho	Río Grande del Sur	Brasil	-27.7106	-51.7606	3629	
3455665	Ouro Verde	ouro verde	Santa Catarina	Brasil	-26.6944	-52.3119	2181	
3455671	Ouro Preto	ouro preto	Minas Gerais	Brasil	-20.3948	-43.5052	77914	
3455724	Ouro	ouro	Santa Catarina	Brasil	-27.3414	-51.6181	7032	abelar do luz
3455729	Ourinhos	ourinhos	San Pablo	Brasil	-22.9789	-49.8706	103970	
3455750	Otacílio Costa	otacilio costa	Santa Catarina	Brasil	-27.4831	-50.1219	17312	
3455769	Osório	osorio	Río Grande del Sur	Brasil	-29.8867	-50.2697	47396	conceicao do arroio,conceicao do arrolo
3455775	Osasco	osasco	San Pablo	Brasil	-23.5325	-46.7917	728615	
3455784	Orleans	orleans	Santa Catarina	Brasil	-28.3589	-49.2914	23661	orleans do sul
3455918	Pedro Osório	pedro osorio	Río Grande del Sur	Brasil	-31.8656	-52.8272	7484	olimpo,paraiso
3455923	Olímpia	olimpia	San Pablo	Brasil	-20.7372	-48.9147	55130	
3456068	Novo Hamburgo	novo hamburgo	Río Grande del Sur	Brasil	-29.6783	-51.1306	253841	novo hamburg,potiguara
3456107	Nova Veneza	nova veneza	Santa Catarina	Brasil	-28.6367	-49.4978	13664	
3456110	Nova Venécia	nova venecia	Espírito Santo	Brasil	-18.7106	-40.4006	50434	
3456117	Nova Serrana	nova serrana	Minas Gerais	Brasil	-19.8761	-44.9836	114791	
3456119	Nova Roma do Sul	nova roma do sul	Río Grande del Sur	Brasil	-28.9892	-51.4085	3466	guaicurus,guararapes,nova roma
3456125	Nova Prata	nova prata	Río Grande del Sur	Brasil	-28.7839	-51.6100	27648	caibate,prata
3456127	Nova Petrópolis	nova petropolis	Río Grande del Sur	Brasil	-29.3764	-51.1144	23300	
3456134	Nova Palma	nova palma	Río Grande del Sur	Brasil	-29.4717	-53.4689	5586	palma
3456136	Nova Pádua	nova padua	Río Grande del Sur	Brasil	-29.0286	-51.3067	2343	
3456138	Nova Odessa	nova odessa	San Pablo	Brasil	-22.7775	-47.2958	62019	
3456147	Nova Lima	nova lima	Minas Gerais	Brasil	-19.9856	-43.8467	120959	
3456149	Nova Laranjeiras	nova laranjeiras	Paraná	Brasil	-25.3069	-52.5414	11507	vila nova laranjeiras
3456152	Severiano de Almeida	severiano de almeida	Río Grande del Sur	Brasil	-27.4331	-52.1161	3406	severiano d almeida
3456160	Nova Iguaçu	nova iguacu	Río de Janeiro	Brasil	-22.7592	-43.4511	843046	
3456166	Nova Friburgo	nova friburgo	Río de Janeiro	Brasil	-22.2819	-42.5311	189939	nueva friburgo
3456172	Nova Esperança do Sul	nova esperanca do sul	Río Grande del Sur	Brasil	-29.4099	-54.8285	4865	esperanca,nova esperanca
3456190	Nova Bréscia	nova brescia	Río Grande del Sur	Brasil	-29.2144	-52.0275	3044	canabarro,tiradentes
3456192	Nova Bassano	nova bassano	Río Grande del Sur	Brasil	-28.7236	-51.7047	9649	silva paes,silva pais
3456199	Nova Araçá	nova araca	Río Grande del Sur	Brasil	-28.6594	-51.7450	4954	araca
3456223	Nossa Senhora do Socorro	nossa senhora do socorro	Sergipe	Brasil	-10.8550	-37.1261	204081	
3456272	Nonoai	nonoai	Río Grande del Sur	Brasil	-27.3617	-52.7714	13719	nonohay
3456283	Niterói	niteroi	Río de Janeiro	Brasil	-22.8833	-43.1036	515317	
3456290	Nilópolis	nilopolis	Río de Janeiro	Brasil	-22.8075	-43.4139	155500	
3456368	Naviraí	navirai	Mato Grosso del Sur	Brasil	-23.0650	-54.1906	55689	
3456370	Navegantes	navegantes	Santa Catarina	Brasil	-26.8989	-48.6542	86401	
3456397	Não-Me-Toque	nao me toque	Río Grande del Sur	Brasil	-28.4592	-52.8208	17898	nao me toques
3456500	Muriaé	muriae	Minas Gerais	Brasil	-21.1306	-42.3664	108447	
3456579	Muliterno	muliterno	Río Grande del Sur	Brasil	-28.3294	-51.7675	1721	
3456586	Muitos Capões	muitos capoes	Río Grande del Sur	Brasil	-28.3142	-51.1817	2879	
3456596	Muçum	mucum	Río Grande del Sur	Brasil	-29.1647	-51.8678	4601	mussum
3456629	Mostardas	mostardas	Río Grande del Sur	Brasil	-31.1068	-50.9172	12847	mostarda,mostardos
3456666	Morro Reuter	morro reuter	Río Grande del Sur	Brasil	-29.5381	-51.0808	6029	
3456707	Morro da Fumaça	morro da fumaca	Santa Catarina	Brasil	-28.6508	-49.2100	18537	
3456735	Morrinhos	morrinhos	Goiás	Brasil	-17.7311	-49.0994	51351	
3456754	Mormaço	mormaco	Río Grande del Sur	Brasil	-28.6922	-52.6922	2756	
3456814	Montes Claros	montes claros	Minas Gerais	Brasil	-16.7350	-43.8617	437601	
3456826	Montenegro	montenegro	Río Grande del Sur	Brasil	-29.6886	-51.4611	64322	sao joao do monte negro
3456827	Monte Mor	monte mor	San Pablo	Brasil	-22.9467	-47.3158	60754	
3456846	Monte Castelo	monte castelo	Santa Catarina	Brasil	-26.4622	-50.2311	7736	
3456854	Monte Belo do Sul	monte belo do sul	Río Grande del Sur	Brasil	-29.1632	-51.6327	2557	catureta,monte bello,monte belo
3456873	Monte Alto	monte alto	San Pablo	Brasil	-21.2611	-48.4964	50772	
3456902	Montauri	montauri	Río Grande del Sur	Brasil	-28.6519	-52.0700	1499	
3456944	Mongaguá	mongagua	San Pablo	Brasil	-24.0931	-46.6208	57648	
3456946	Mondaí	mondai	Santa Catarina	Brasil	-27.1028	-53.4019	10066	mondahy
3456998	Mogi Mirim	mogi mirim	San Pablo	Brasil	-22.4319	-46.9578	93650	
3457000	Mogi Guaçu	mogi guacu	San Pablo	Brasil	-22.3677	-46.9455	160318	
3457001	Mogi das Cruzes	mogi das cruzes	San Pablo	Brasil	-23.5228	-46.1883	325746	
3457025	Mococa	mococa	San Pablo	Brasil	-21.4678	-47.0047	67681	
3457086	Mirim Doce	mirim doce	Santa Catarina	Brasil	-27.1964	-50.0767	2511	mirim
3457095	Mirassol	mirassol	San Pablo	Brasil	-20.8192	-49.5211	60303	
3457147	Mineiros	mineiros	Goiás	Brasil	-17.5694	-52.5511	70081	
3457262	Vale Verde	vale verde	Río Grande del Sur	Brasil	-29.7838	-52.1843	3150	melos
3457272	Meleiro	meleiro	Santa Catarina	Brasil	-28.8286	-49.6358	7006	
3457359	Medianeira	medianeira	Paraná	Brasil	-25.2953	-54.0939	46574	nova santa medianeira
3457373	Maximiliano de Almeida	maximiliano de almeida	Río Grande del Sur	Brasil	-27.6322	-51.8033	4191	maximiliano d almeida
3457376	Itapuca	itapuca	Río Grande del Sur	Brasil	-28.7801	-52.1723	1937	mauricio cardoso
3457381	Mauá	maua	San Pablo	Brasil	-23.6678	-46.4614	418261	
3457406	Matos Costa	matos costa	Santa Catarina	Brasil	-26.4731	-51.1483	2761	
3457487	Matelândia	matelandia	Paraná	Brasil	-25.2404	-53.9824	18107	metelandia
3457509	Matão	matao	San Pablo	Brasil	-21.6033	-48.3658	79033	
3457519	Mato Leitão	mato leitao	Río Grande del Sur	Brasil	-29.5244	-52.1286	4859	
3457551	Mata	mata	Río Grande del Sur	Brasil	-29.5656	-54.4603	4698	matta
3457562	Maçambara	macambara	Río Grande del Sur	Brasil	-29.1428	-56.0650	4425	recreio
3457623	Marques de Souza	marques de souza	Río Grande del Sur	Brasil	-29.3275	-52.0925	3969	souza
3457641	Marmeleiro	marmeleiro	Paraná	Brasil	-26.1494	-53.0261	14387	
3457659	Mariópolis	mariopolis	Paraná	Brasil	-26.3547	-52.5586	6371	maropolis
3457671	Maringá	maringa	Paraná	Brasil	-23.4253	-51.9386	409657	
3457692	Marília	marilia	San Pablo	Brasil	-22.2139	-49.9458	237627	
3457708	Maricá	marica	Río de Janeiro	Brasil	-22.9194	-42.8186	211986	
3457734	Mariana Pimentel	mariana pimentel	Río Grande del Sur	Brasil	-30.3525	-51.5831	3916	
3457736	Mariana	mariana	Minas Gerais	Brasil	-20.3778	-43.4161	61387	
3457757	Vila Maria	vila maria	Río Grande del Sur	Brasil	-28.5347	-52.1536	4413	perola
3457766	Marema	marema	Santa Catarina	Brasil	-26.8022	-52.6253	2184	
3457772	Marechal Cândido Rondon	marechal candido rondon	Paraná	Brasil	-24.5561	-54.0567	53495	
3457792	Marcelino Ramos	marcelino ramos	Río Grande del Sur	Brasil	-27.4617	-51.9064	4320	marcellino ramos
3457809	Maravilha	maravilha	Santa Catarina	Brasil	-26.7608	-53.1725	26116	
3457817	Marau	marau	Río Grande del Sur	Brasil	-28.4492	-52.2000	44858	
3457821	Maratá	marata	Río Grande del Sur	Brasil	-29.5489	-51.5539	2470	marala
3457861	Maracajá	maracaja	Santa Catarina	Brasil	-28.8464	-49.4634	7815	morretes
3457874	Maquiné	maquine	Río Grande del Sur	Brasil	-29.6750	-50.2072	7418	
3457883	Manoel Viana	manoel viana	Río Grande del Sur	Brasil	-29.5892	-55.4828	6801	coronel manoel viana
3457952	Manhuaçu	manhuacu	Minas Gerais	Brasil	-20.2581	-42.0336	91886	
3457967	Mangueirinha	mangueirinha	Paraná	Brasil	-25.9411	-52.1756	16642	manguairinha
3458131	Mairiporã	mairipora	San Pablo	Brasil	-23.3186	-46.5867	101937	
3458142	Magé	mage	Río de Janeiro	Brasil	-22.6528	-43.0406	244142	
3458147	Mafra	mafra	Santa Catarina	Brasil	-26.1114	-49.8053	56561	
3458193	Macieira	macieira	Santa Catarina	Brasil	-26.8556	-51.3781	1778	
3458217	Machadinho	machadinho	Río Grande del Sur	Brasil	-27.5669	-51.6678	5735	
3458237	Macaúbas	macaubas	Bahía	Brasil	-13.0194	-42.6986	50161	
3458266	Macaé	macae	Río de Janeiro	Brasil	-22.3848	-41.7832	264439	
3458329	Luziânia	luziania	Goiás	Brasil	-16.2525	-47.9503	221262	
3458330	Luzerna	luzerna	Santa Catarina	Brasil	-27.1328	-51.4672	5794	bom retiro
3458406	Louveira	louveira	San Pablo	Brasil	-23.0864	-46.9506	51847	
3458425	Lorena	lorena	San Pablo	Brasil	-22.7308	-45.1247	89125	
3458437	Lontras	lontras	Santa Catarina	Brasil	-27.1661	-49.5419	12873	
3458449	Londrina	londrina	Paraná	Brasil	-23.3103	-51.1628	581382	
3458494	Lins	lins	San Pablo	Brasil	-21.6786	-49.7425	78503	
3458498	Linhares	linhares	Espírito Santo	Brasil	-19.3911	-40.0722	183797	
3458575	Limeira	limeira	San Pablo	Brasil	-22.5647	-47.4017	291869	
3458616	Liberato Salzano	liberato salzano	Río Grande del Sur	Brasil	-27.6000	-53.0728	4781	baitaca
3458632	Leopoldina	leopoldina	Minas Gerais	Brasil	-21.5319	-42.6431	51145	
3458645	Lençóis Paulista	lencois paulista	San Pablo	Brasil	-22.5986	-48.8003	68990	
3458662	Leme	leme	San Pablo	Brasil	-22.1856	-47.3903	101537	
3458671	Lebon Régis	lebon regis	Santa Catarina	Brasil	-26.9289	-50.6953	11472	
3458676	Minas do Leão	minas do leao	Río Grande del Sur	Brasil	-30.1402	-52.0451	7505	leao,mina do leao,mina do loao
3458691	Lavras do Sul	lavras do sul	Río Grande del Sur	Brasil	-30.8131	-53.8950	7444	lavras,lavras do batovi
3458696	Lavras	lavras	Minas Gerais	Brasil	-21.2453	-44.9997	110682	
3458721	Lauro Müller	lauro muller	Santa Catarina	Brasil	-28.3928	-49.3967	14381	louro muller
3458729	Laurentino	laurentino	Santa Catarina	Brasil	-27.2167	-49.7331	7932	
3458746	Laranjeiras do Sul	laranjeiras do sul	Paraná	Brasil	-25.4078	-52.4161	32139	iguacu,iguassu,laranginha,laranjeiras
3458930	Lages	lages	Santa Catarina	Brasil	-27.8161	-50.3261	172458	
3458974	Lajeado Grande	lajeado grande	Santa Catarina	Brasil	-26.8581	-52.5672	1702	
3459035	Lajeado	lajeado	Río Grande del Sur	Brasil	-29.4669	-51.9614	93646	costao,lageado
3459094	Laguna	laguna	Santa Catarina	Brasil	-28.4825	-48.7808	42785	
3459126	Lagoa Vermelha	lagoa vermelha	Río Grande del Sur	Brasil	-28.2086	-51.5258	27659	
3459138	Lagoa Santa	lagoa santa	Minas Gerais	Brasil	-19.6301	-43.9009	81299	
3459156	Lagoão	lagoao	Río Grande del Sur	Brasil	-29.2350	-52.7958	5341	
3459251	Lagoa da Prata	lagoa da prata	Minas Gerais	Brasil	-20.0225	-45.5436	53927	
3459342	Lagarto	lagarto	Sergipe	Brasil	-10.9172	-37.6500	101579	
3459357	Lacerdópolis	lacerdopolis	Santa Catarina	Brasil	-27.2600	-51.5558	2248	
3459447	Jupiá	jupia	Santa Catarina	Brasil	-26.3983	-52.7278	2555	
3459462	Jundiaí	jundiai	San Pablo	Brasil	-23.1864	-46.8842	443221	
3459495	Júlio de Castilhos	julio de castilhos	Río Grande del Sur	Brasil	-29.2269	-53.6817	18226	julio do castilhos
3459505	Juiz de Fora	juiz de fora	Minas Gerais	Brasil	-21.7642	-43.3503	540756	
3459668	José Boiteux	jose boiteux	Santa Catarina	Brasil	-26.9583	-49.6281	5985	
3459712	Joinville	joinville	Santa Catarina	Brasil	-26.3044	-48.8456	664500	
3459713	Jóia	joia	Río Grande del Sur	Brasil	-28.6467	-54.1222	7184	inconfidencia,vilajoia
3459796	João Monlevade	joao monlevade	Minas Gerais	Brasil	-19.8100	-43.1736	83360	
3459859	Picada Café	picada cafe	Río Grande del Sur	Brasil	-29.4515	-51.1334	5351	joaneta
3459869	Joaçaba	joacaba	Santa Catarina	Brasil	-27.1781	-51.5047	30146	cruzeiro,cruzeiro do sul,juacaba,limeira
3459943	Jequié	jequie	Bahía	Brasil	-13.8588	-40.0851	127475	
3460005	Jaú	jau	San Pablo	Brasil	-22.2964	-48.5578	133497	
3460064	Jataí	jatai	Goiás	Brasil	-17.8794	-51.7217	105729	
3460070	Jari	jari	Río Grande del Sur	Brasil	-29.2914	-54.2239	3349	jary
3460102	Jaraguá do Sul	jaragua do sul	Santa Catarina	Brasil	-26.4861	-49.0667	199519	
3460112	Jaquirana	jaquirana	Río Grande del Sur	Brasil	-28.8847	-50.3578	3690	chapeo,chapeu,cicaba
3460132	Japeri	japeri	Río de Janeiro	Brasil	-22.6431	-43.6533	102171	
3460148	Januária	januaria	Minas Gerais	Brasil	-15.4795	-44.3652	65150	
3460170	Jandira	jandira	San Pablo	Brasil	-23.5275	-46.9025	118045	
3460174	Janaúba	janauba	Minas Gerais	Brasil	-15.8025	-43.3089	70699	
3460197	Jaguaruna	jaguaruna	Santa Catarina	Brasil	-28.6214	-49.0253	20375	
3460200	Jaguariúna	jaguariuna	San Pablo	Brasil	-22.7056	-46.9858	58722	
3460221	Jaguari	jaguari	Río Grande del Sur	Brasil	-29.4975	-54.6900	10579	jaguary
3460232	Jaguarão	jaguarao	Río Grande del Sur	Brasil	-32.5661	-53.3758	26500	
3460242	Jaguaquara	jaguaquara	Bahía	Brasil	-13.5306	-39.9708	54673	
3460261	Jacutinga	jacutinga	Río Grande del Sur	Brasil	-27.7289	-52.5350	3338	
3460289	Jacuizinho	jacuizinho	Río Grande del Sur	Brasil	-29.0322	-53.0633	2040	jacuisinho
3460344	Jacobina	jacobina	Bahía	Brasil	-11.1814	-40.5137	82590	
3460351	Jacinto Machado	jacinto machado	Santa Catarina	Brasil	-28.9975	-49.7636	10624	volta grande
3460370	Jacareí	jacarei	San Pablo	Brasil	-23.3053	-45.9658	250952	
3460441	Jaboticabal	jaboticabal	San Pablo	Brasil	-21.2547	-48.3222	77652	
3460442	Jaboticaba	jaboticaba	Río Grande del Sur	Brasil	-27.6308	-53.2772	3779	
3460472	Jaborá	jabora	Santa Catarina	Brasil	-27.1758	-51.7336	4310	sao roque
3460484	Ivoti	ivoti	Río Grande del Sur	Brasil	-29.5911	-51.1606	24690	bom jardim
3460486	Ivorá	ivora	Río Grande del Sur	Brasil	-29.5203	-53.5806	1929	
3460514	Ituporanga	ituporanga	Santa Catarina	Brasil	-27.4144	-49.6025	25355	salto grande
3460522	Itumbiara	itumbiara	Goiás	Brasil	-18.4192	-49.2153	113322	
3460523	Ituiutaba	ituiutaba	Minas Gerais	Brasil	-18.9743	-49.4621	106775	
3460535	Itu	itu	San Pablo	Brasil	-23.2642	-47.2992	175047	
3460584	Itaúna	itauna	Minas Gerais	Brasil	-20.0753	-44.5764	97669	
3460597	Itatiba do Sul	itatiba do sul	Río Grande del Sur	Brasil	-27.3850	-52.4556	3208	itatiba
3460598	Itatiba	itatiba	San Pablo	Brasil	-23.0058	-46.8389	122581	
3460605	Itati	itati	Río Grande del Sur	Brasil	-29.4897	-50.1006	2638	itapeva
3460629	Itaqui	itaqui	Río Grande del Sur	Brasil	-29.1253	-56.5531	35768	itaquy
3460644	Itaquaquecetuba	itaquaquecetuba	San Pablo	Brasil	-23.4861	-46.3483	369275	
3460698	Itapiranga	itapiranga	Santa Catarina	Brasil	-27.1694	-53.7122	16638	
3460699	Itapira	itapira	San Pablo	Brasil	-22.4361	-46.8217	72022	
3460718	Itapevi	itapevi	San Pablo	Brasil	-23.5489	-46.9342	240961	
3460723	Itapeva	itapeva	San Pablo	Brasil	-23.9822	-48.8756	89728	
3460728	Itapetininga	itapetininga	San Pablo	Brasil	-23.5917	-48.0531	164256	
3460730	Itapetinga	itapetinga	Bahía	Brasil	-15.2489	-40.2478	76795	
3460733	Itaperuna	itaperuna	Río de Janeiro	Brasil	-21.2050	-41.8878	107246	
3460740	Itapema	itapema	Santa Catarina	Brasil	-27.0903	-48.6114	75940	
3460744	Itapejara d’Oeste	itapejara d oeste	Paraná	Brasil	-25.9662	-52.8160	12344	itapejara
3460748	Itapecerica da Serra	itapecerica da serra	San Pablo	Brasil	-23.7169	-46.8492	163003	
3460791	Itanhaém	itanhaem	San Pablo	Brasil	-24.1831	-46.7889	112476	
3460826	Itamaraju	itamaraju	Bahía	Brasil	-17.0392	-39.5311	64455	
3460834	Itajubá	itajuba	Minas Gerais	Brasil	-22.4256	-45.4528	93073	
3460845	Itajaí	itajai	Santa Catarina	Brasil	-26.9078	-48.6619	294850	
3460899	Itaguaí	itaguai	Río de Janeiro	Brasil	-22.8522	-43.7753	123980	
3460949	Itabuna	itabuna	Bahía	Brasil	-14.7856	-39.2803	196344	
3460950	Itaboraí	itaborai	Río de Janeiro	Brasil	-22.7444	-42.8594	240040	
3460954	Itabirito	itabirito	Minas Gerais	Brasil	-20.2533	-43.8014	53365	
3460960	Itabira	itabira	Minas Gerais	Brasil	-19.6192	-43.2269	118053	
3460966	Itaberaba	itaberaba	Bahía	Brasil	-12.5275	-40.3069	64646	
3460974	Itabaiana	itabaiana	Sergipe	Brasil	-10.6850	-37.4253	103440	
3460976	Itaara	itaara	Río Grande del Sur	Brasil	-29.6097	-53.7647	5572	
3460981	Itá	ita	Santa Catarina	Brasil	-27.2778	-52.3274	7067	
3461013	Irecê	irece	Bahía	Brasil	-11.3042	-41.8558	74507	
3461017	Irati	irati	Paraná	Brasil	-25.4672	-50.6511	59250	
3461035	Miraguaí	miraguai	Río Grande del Sur	Brasil	-27.4942	-53.6861	4427	
3461042	Irani	irani	Santa Catarina	Brasil	-27.0247	-51.9017	10195	
3461052	Iraí	irai	Río Grande del Sur	Brasil	-27.1936	-53.2506	7482	irahy
3461054	Iraceminha	iraceminha	Santa Catarina	Brasil	-26.8225	-53.2744	3986	
3461064	Ipumirim	ipumirim	Santa Catarina	Brasil	-27.0767	-52.1356	7816	engano,rio branco
3461077	Ipuaçu	ipuacu	Santa Catarina	Brasil	-26.6314	-52.4550	7730	
3461088	Iporã do Oeste	ipora do oeste	Santa Catarina	Brasil	-26.9880	-53.5346	0	ipora,ipura
3461123	Ipira	ipira	Santa Catarina	Brasil	-27.4036	-51.7731	4578	ipyra
3461124	Ipirá	ipira	Bahía	Brasil	-12.1583	-39.7372	59435	
3461139	Ipê	ipe	Río Grande del Sur	Brasil	-28.8200	-51.2792	5399	
3461144	Ipatinga	ipatinga	Minas Gerais	Brasil	-19.4683	-42.5367	235311	
3461155	Iomerê	iomere	Santa Catarina	Brasil	-27.0042	-51.2422	2877	sao luis
3461194	Inhumas	inhumas	Goiás	Brasil	-16.3578	-49.4961	52204	
3461229	Inhacorá	inhacora	Río Grande del Sur	Brasil	-27.8831	-54.0169	2014	
3461300	Independência	independencia	Río Grande del Sur	Brasil	-27.8333	-54.1883	6427	
3461311	Indaiatuba	indaiatuba	San Pablo	Brasil	-23.0884	-47.2119	256223	
3461316	Indaial	indaial	Santa Catarina	Brasil	-26.8978	-49.2317	70900	
3461370	Imbituba	imbituba	Santa Catarina	Brasil	-28.2400	-48.6703	52579	henrique lage,henrique laje
3461399	Imaruí	imarui	Santa Catarina	Brasil	-28.3414	-48.8200	11881	imaruhy
3461400	Ilópolis	ilopolis	Río Grande del Sur	Brasil	-28.9267	-52.1242	4157	
3461408	Ilhéus	ilheus	Bahía	Brasil	-14.7991	-39.0323	189149	
3461444	Ijuí	ijui	Río Grande del Sur	Brasil	-28.3878	-53.9147	84780	ijuhy
3461481	Igrejinha	igrejinha	Río Grande del Sur	Brasil	-29.5744	-50.7903	32808	
3461519	Içara	icara	Santa Catarina	Brasil	-28.7133	-49.3000	57247	aliatar
3461528	Ibiúna	ibiuna	San Pablo	Brasil	-23.6564	-47.2225	75605	
3461550	Ibitinga	ibitinga	San Pablo	Brasil	-21.7578	-48.8289	60600	
3461559	Ibirubá	ibiruba	Río Grande del Sur	Brasil	-28.6275	-53.0897	21583	
3461563	Ibirité	ibirite	Minas Gerais	Brasil	-20.0219	-44.0589	179582	
3461569	Ibirapuitã	ibirapuita	Río Grande del Sur	Brasil	-28.6247	-52.5114	3723	
3461576	Ibirama	ibirama	Santa Catarina	Brasil	-27.0569	-49.5178	19862	hamonia
3461578	Ibiraiaras	ibiraiaras	Río Grande del Sur	Brasil	-28.3700	-51.6364	6776	hibiraiaras,hibiraires,sao jose
3461588	Ibiporã	ibipora	Paraná	Brasil	-23.2692	-51.0481	51603	
3461605	Ibicaré	ibicare	Santa Catarina	Brasil	-27.0919	-51.3650	3269	itapui
3461612	Ibiam	ibiam	Santa Catarina	Brasil	-27.1814	-51.2369	2008	ibia
3461619	Ibiaçá	ibiaca	Río Grande del Sur	Brasil	-28.0569	-51.8547	4527	
3461627	Ibarama	ibarama	Río Grande del Sur	Brasil	-29.4194	-53.1347	3732	colonia sao paulo,ibacatu,sao paulo
3461649	Humaitá	humaita	Río Grande del Sur	Brasil	-27.5631	-53.9742	4681	
3461653	Hulha Negra	hulha negra	Río Grande del Sur	Brasil	-31.4042	-53.8694	5976	rio negra,rio negro,uiuna
3461655	Hortolândia	hortolandia	San Pablo	Brasil	-22.8583	-47.2200	236641	
3461659	Horizontina	horizontina	Río Grande del Sur	Brasil	-27.6258	-54.3078	19389	
3461680	Herval	herval	Río Grande del Sur	Brasil	-32.0236	-53.3956	6191	erval
3461707	Harmonia	harmonia	Río Grande del Sur	Brasil	-29.5478	-51.4256	5378	
3461724	Gurupi	gurupi	Tocantins	Brasil	-11.7292	-49.0686	87545	
3461763	Guaxupé	guaxupe	Minas Gerais	Brasil	-21.3053	-46.7128	52078	
3461783	Guatambú	guatambu	Santa Catarina	Brasil	-27.1319	-52.7872	8425	
3461786	Guarulhos	guarulhos	San Pablo	Brasil	-23.4628	-46.5333	1345364	
3461788	Guarujá do Sul	guaruja do sul	Santa Catarina	Brasil	-26.3848	-53.5259	0	guaruja
3461789	Guarujá	guaruja	San Pablo	Brasil	-23.9931	-46.2564	294871	
3461859	Guaratinguetá	guaratingueta	San Pablo	Brasil	-22.8164	-45.1925	118044	
3461879	Guarapuava	guarapuava	Paraná	Brasil	-25.3905	-51.4654	189630	
3461888	Guarapari	guarapari	Espírito Santo	Brasil	-20.6718	-40.5020	136311	
3461891	Guarani das Missões	guarani das missoes	Río Grande del Sur	Brasil	-28.1408	-54.5581	7415	comandahy,guaramano,guarani
3461922	Guaraciaba	guaraciaba	Santa Catarina	Brasil	-26.5992	-53.5181	10796	
3461936	Guará	guara		Brasil	-15.8098	-47.9720	125703	
3461941	Guaporé	guapore	Río Grande del Sur	Brasil	-28.8456	-51.8903	25268	guaporema
3461949	Guapimirim	guapimirim	Río de Janeiro	Brasil	-22.5372	-42.9819	54300	
3461973	Guanambi	guanambi	Bahía	Brasil	-14.2233	-42.7814	84928	
3462038	Guabiju	guabiju	Río Grande del Sur	Brasil	-28.5408	-51.6903	1417	
3462087	Gravatal	gravatal	Santa Catarina	Brasil	-28.3311	-49.0353	12435	gravata
3462089	Gravataí	gravatai	Río Grande del Sur	Brasil	-29.9422	-50.9928	265074	gravatahy
3462101	Grão-Pará	grao para	Santa Catarina	Brasil	-28.1850	-49.2147	6277	
3462282	Gramado Xavier	gramado xavier	Río Grande del Sur	Brasil	-29.2681	-52.5789	3304	
3462284	Gramado	gramado	Río Grande del Sur	Brasil	-29.3786	-50.8739	40134	
3462315	Governador Valadares	governador valadares	Minas Gerais	Brasil	-18.8511	-41.9494	266561	
3462377	Goiânia	goiania	Goiás	Brasil	-16.6786	-49.2539	1536097	
3462378	Goianésia	goianesia	Goiás	Brasil	-15.3175	-49.1175	73707	
3462400	Glorinha	glorinha	Río Grande del Sur	Brasil	-29.8806	-50.7831	7658	
3462419	Giruá	girua	Río Grande del Sur	Brasil	-28.0283	-54.3497	16013	jirua
3462439	Getúlio Vargas	getulio vargas	Río Grande del Sur	Brasil	-27.8903	-52.2275	16602	erechim
3462486	São Vicente do Sul	sao vicente do sul	Río Grande del Sur	Brasil	-29.6917	-54.6794	8097	general vargas,sao vicente
3462497	General Carneiro	general carneiro	Paraná	Brasil	-26.4275	-51.3156	13685	iratim,iratym
3462500	General Câmara	general camara	Río Grande del Sur	Brasil	-29.9050	-51.7603	7612	
3462517	Gaurama	gaurama	Río Grande del Sur	Brasil	-27.5842	-52.0942	5665	barro,guarama
3462535	Gaspar	gaspar	Santa Catarina	Brasil	-26.9314	-48.9589	73053	
3462539	Garruchos	garruchos	Río Grande del Sur	Brasil	-28.1836	-55.6389	2688	porto dos garruchos
3462549	Garopaba	garopaba	Santa Catarina	Brasil	-28.0233	-48.6133	23579	garopada
3462557	Garibaldi	garibaldi	Río Grande del Sur	Brasil	-29.2561	-51.5336	35440	
3462672	Gama	gama		Brasil	-16.0251	-48.0712	139467	
3462675	Galvão	galvao	Santa Catarina	Brasil	-26.4550	-52.6858	3210	
3462916	Frutal	frutal	Minas Gerais	Brasil	-20.0247	-48.9406	58588	
3462941	Frei Rogério	frei rogerio	Santa Catarina	Brasil	-27.1747	-50.8047	2411	
3462956	Frederico Westphalen	frederico westphalen	Río Grande del Sur	Brasil	-27.3592	-53.3944	31498	
3462964	Franco da Rocha	franco da rocha	San Pablo	Brasil	-23.3217	-46.7269	144849	
3462980	Francisco Morato	francisco morato	San Pablo	Brasil	-23.2817	-46.7453	165139	
3462986	Lucas do Rio Verde	lucas do rio verde	Mato Grosso	Brasil	-13.0713	-55.9148	92256	
3462996	Francisco Beltrão	francisco beltrao	Paraná	Brasil	-26.0811	-53.0550	102312	
3463011	Franca	franca	San Pablo	Brasil	-20.5386	-47.4008	365494	
3463030	Foz do Iguaçu	foz do iguacu	Paraná	Brasil	-25.5478	-54.5881	297352	foz de iguassu,foz de iguazu,foz do iguassu,iguassu
3463040	Fortaleza dos Valos	fortaleza dos valos	Río Grande del Sur	Brasil	-28.7972	-53.2228	4477	
3463066	Forquilhinha	forquilhinha	Santa Catarina	Brasil	-28.7475	-49.4722	27211	forquilinho
3463140	Formosa	formosa	Goiás	Brasil	-15.5372	-47.3344	115901	
3463152	Formigueiro	formigueiro	Río Grande del Sur	Brasil	-30.0003	-53.4992	6413	
3463174	Formiga	formiga	Minas Gerais	Brasil	-20.4644	-45.4264	68248	
3463187	Fontoura Xavier	fontoura xavier	Río Grande del Sur	Brasil	-28.9828	-52.3458	9550	
3463237	Florianópolis	florianopolis	Santa Catarina	Brasil	-27.5967	-48.5492	508826	
3463238	Floriano Peixoto	floriano peixoto	Río Grande del Sur	Brasil	-27.8606	-52.0844	1668	
3463271	Flores da Cunha	flores da cunha	Río Grande del Sur	Brasil	-29.0289	-51.1817	31063	
3463422	Ferraz de Vasconcelos	ferraz de vasconcelos	San Pablo	Brasil	-23.5408	-46.3686	179198	
3463432	Fernandópolis	fernandopolis	San Pablo	Brasil	-20.2839	-50.2464	71186	
3463449	Feliz	feliz	Río Grande del Sur	Brasil	-29.4508	-51.3064	13764	
3463478	Feira de Santana	feira de santana	Bahía	Brasil	-12.2667	-38.9667	616272	
3463555	Faxinal do Soturno	faxinal do soturno	Río Grande del Sur	Brasil	-29.5747	-53.4447	6702	faxinal
3463558	Faxinal dos Guedes	faxinal dos guedes	Santa Catarina	Brasil	-26.8528	-52.2603	11192	fachinal dos guedes
3463605	Farroupilha	farroupilha	Río Grande del Sur	Brasil	-29.2250	-51.3478	70286	
3463646	Fagundes Varela	fagundes varela	Río Grande del Sur	Brasil	-28.8808	-51.6975	2566	
3463668	Extrema	extrema	Minas Gerais	Brasil	-22.8547	-46.3183	53482	
3463690	Eunápolis	eunapolis	Bahía	Brasil	-16.3775	-39.5803	121067	
3463695	Eugênio de Castro	eugenio de castro	Río Grande del Sur	Brasil	-28.5261	-54.1492	2633	
3463698	Euclides da Cunha	euclides da cunha	Bahía	Brasil	-10.5075	-39.0158	61456	
3463761	Estrela	estrela	Río Grande del Sur	Brasil	-29.5019	-51.9664	32183	estrella
3463762	Estrela	estrela	Río Grande del Sur	Brasil	-28.0611	-50.9383	24200	
3463859	Esteio	esteio	Río Grande del Sur	Brasil	-29.8614	-51.1792	76137	
3463865	Estância Velha	estancia velha	Río Grande del Sur	Brasil	-29.6483	-51.1739	50672	genuino sampaio
3463900	Estância	estancia	Sergipe	Brasil	-11.2683	-37.4383	65078	
3463916	Espumoso	espumoso	Río Grande del Sur	Brasil	-28.7247	-52.8497	15594	
3463958	Espigão Alto do Iguaçu	espigao alto do iguacu	Paraná	Brasil	-25.4252	-52.8404	4797	espigao alto
3463982	Esperança do Sul	esperanca do sul	Río Grande del Sur	Brasil	-27.3630	-53.9900	3226	esperanca
3464008	Esmeraldas	esmeraldas	Minas Gerais	Brasil	-19.7625	-44.3139	85598	
3464009	Esmeralda	esmeralda	Río Grande del Sur	Brasil	-28.0536	-51.1903	3195	esmaratita,sao joao baptista
3464038	Herveiras	herveiras	Río Grande del Sur	Brasil	-29.4067	-52.6525	2565	ilerneiras
3464042	Erval Velho	erval velho	Santa Catarina	Brasil	-27.2756	-51.4419	4885	arcoverde,herval velho,sao sebastiao do erval
3464043	Erval Seco	erval seco	Río Grande del Sur	Brasil	-27.5492	-53.5042	6787	herval seco
3464045	Erval Grande	erval grande	Río Grande del Sur	Brasil	-27.3906	-52.5706	4930	
3464046	Herval d’Oeste	herval d oeste	Santa Catarina	Brasil	-27.1752	-51.4922	0	erval,erval d oeste,herval
3464063	Ernestina	ernestina	Río Grande del Sur	Brasil	-28.4989	-52.5733	3034	
3464073	Erechim	erechim	Río Grande del Sur	Brasil	-27.6346	-52.2754	96087	boa vista do erechim,erequim,erexim,jose bonifacio,paiol grande
3464075	Erebango	erebango	Río Grande del Sur	Brasil	-27.8553	-52.3019	3054	
3464104	Entre-Ijuís	entre ijuis	Río Grande del Sur	Brasil	-28.3589	-54.2678	9158	colonia da barra
3464255	Encruzilhada do Sul	encruzilhada do sul	Río Grande del Sur	Brasil	-30.5439	-52.5219	25960	encruzilhada
3464274	Encantado	encantado	Río Grande del Sur	Brasil	-29.2361	-51.8697	22962	
3464304	Embu-Guaçu	embu guacu	San Pablo	Brasil	-23.8322	-46.8114	66970	
3464305	Embu das Artes	embu das artes	San Pablo	Brasil	-23.6489	-46.8522	259788	
3464374	Duque de Caxias	duque de caxias	Río de Janeiro	Brasil	-22.7856	-43.3117	866347	
3464431	Augusto Pestana	augusto pestana	Río Grande del Sur	Brasil	-28.5149	-53.9925	7149	doutor pestana
3464436	Doutor Maurício Cardoso	doutor mauricio cardoso	Río Grande del Sur	Brasil	-27.5058	-54.3608	4470	mauricio cardoso
3464460	Dourados	dourados	Mato Grosso del Sur	Brasil	-22.2211	-54.8056	264017	
3464527	Dona Francisca	dona francisca	Río Grande del Sur	Brasil	-29.6217	-53.3572	3079	iraiti
3464547	Dom Pedrito	dom pedrito	Río Grande del Sur	Brasil	-30.9828	-54.6731	36981	
3464569	Dom Feliciano	dom feliciano	Río Grande del Sur	Brasil	-30.7042	-52.1075	15487	colonia sao feliciano
3464579	Dois Vizinhos	dois vizinhos	Paraná	Brasil	-25.7336	-53.0572	44869	
3464586	Dois Lajeados	dois lajeados	Río Grande del Sur	Brasil	-28.9834	-51.8427	3097	dois lageados
3464598	Dois Irmãos	dois irmaos	Río Grande del Sur	Brasil	-29.5803	-51.0853	30709	
3464688	Divinópolis	divinopolis	Minas Gerais	Brasil	-20.1436	-44.8907	231091	
3464705	Dionísio Cerqueira	dionisio cerqueira	Santa Catarina	Brasil	-26.2550	-53.6397	15008	dyonisio cerqueira
3464713	Dias d'Ávila	dias d avila	Bahía	Brasil	-12.6125	-38.2969	71485	
3464737	Diamante d’Oeste	diamante d oeste	Paraná	Brasil	-24.9449	-54.1037	4557	diamante
3464739	Diadema	diadema	San Pablo	Brasil	-23.6861	-46.6228	403579	
3464801	Descanso	descanso	Santa Catarina	Brasil	-26.8261	-53.5017	8530	
3464819	Derrubadas	derrubadas	Río Grande del Sur	Brasil	-27.2647	-53.8608	2751	
3464891	Curvelo	curvelo	Minas Gerais	Brasil	-18.7564	-44.4308	80665	
3464974	Curitibanos	curitibanos	Santa Catarina	Brasil	-27.2828	-50.5844	40045	curitybanos
3464975	Curitiba	curitiba	Paraná	Brasil	-25.4278	-49.2731	1948626	
3465003	Cunha Porã	cunha pora	Santa Catarina	Brasil	-26.8936	-53.1681	10953	cunha
3465038	Cuiabá	cuiaba	Mato Grosso	Brasil	-15.5961	-56.0967	618124	
3465059	Cubatão	cubatao	San Pablo	Brasil	-23.8950	-46.4253	114870	
3465067	Cruz Machado	cruz machado	Paraná	Brasil	-26.0175	-51.3467	18741	cruz muchado
3465080	Cruzeiro do Sul	cruzeiro do sul	Río Grande del Sur	Brasil	-29.5128	-51.9853	11600	cruzeiro,setembrina,setembrinha
3465090	Cruzeiro	cruzeiro	San Pablo	Brasil	-22.5732	-44.9711	82571	
3465105	Cruz das Almas	cruz das almas	Bahía	Brasil	-12.6700	-39.1019	60348	
3465108	Cruz Alta	cruz alta	Río Grande del Sur	Brasil	-28.6440	-53.6063	58913	
3465164	Cristalina	cristalina	Goiás	Brasil	-16.7677	-47.6153	60210	
3465181	Crissiumal	crissiumal	Río Grande del Sur	Brasil	-27.4997	-54.1011	13269	criciumal
3465196	Criciúma	criciuma	Santa Catarina	Brasil	-28.6775	-49.3697	227438	creciuna,cresciuma
3465233	Coxilha	coxilha	Río Grande del Sur	Brasil	-28.1272	-52.2961	2667	cochilha
3465276	Cotiporã	cotipora	Río Grande del Sur	Brasil	-28.9944	-51.6958	3846	catipora,monte veneto,salinora
3465284	Cotia	cotia	San Pablo	Brasil	-23.6039	-46.9192	253608	
3465320	Cosmópolis	cosmopolis	San Pablo	Brasil	-22.6458	-47.1961	73474	
3465323	Candói	candoi	Paraná	Brasil	-25.5706	-52.0512	14973	carvo branco,corvo branco
3465325	Colinas	colinas	Río Grande del Sur	Brasil	-29.3893	-51.8693	2423	corvo
3465329	Coruripe	coruripe	Alagoas	Brasil	-10.1256	-36.1756	57294	
3465342	Corumbá	corumba	Mato Grosso del Sur	Brasil	-19.0092	-57.6533	98751	
3465409	Correia Pinto	correia pinto	Santa Catarina	Brasil	-27.5847	-50.3611	15727	correa pinto
3465459	Coronel Vivida	coronel vivida	Paraná	Brasil	-25.9797	-52.5678	20580	
3465464	Coronel Pilar	coronel pilar	Río Grande del Sur	Brasil	-29.2722	-51.6858	1607	floriano peixoto
3465465	Passos Maia	passos maia	Santa Catarina	Brasil	-26.7803	-52.0606	4034	coronel passos maia
3465468	Coronel Martins	coronel martins	Santa Catarina	Brasil	-26.5122	-52.6692	2065	
3465474	Coronel Freitas	coronel freitas	Santa Catarina	Brasil	-26.9086	-52.7031	10388	
3465476	Coronel Fabriciano	coronel fabriciano	Minas Gerais	Brasil	-19.5186	-42.6289	108708	
3465480	Coronel Bicaco	coronel bicaco	Río Grande del Sur	Brasil	-27.7156	-53.7014	6144	
3465481	Coronel Barros	coronel barros	Río Grande del Sur	Brasil	-28.3831	-54.0656	2822	
3465557	Coqueiros do Sul	coqueiros do sul	Río Grande del Sur	Brasil	-28.1187	-52.7818	2211	coqueiros
3465624	Contagem	contagem	Minas Gerais	Brasil	-19.9317	-44.0536	627123	
3465629	Constantina	constantina	Río Grande del Sur	Brasil	-27.7347	-52.9922	10385	benjamin constant
3465644	Conselheiro Lafaiete	conselheiro lafaiete	Minas Gerais	Brasil	-20.6603	-43.7861	138946	
3465671	Congonhas	congonhas	Minas Gerais	Brasil	-20.5053	-43.8588	52890	
3465700	Condor	condor	Río Grande del Sur	Brasil	-28.2078	-53.4872	6406	icacu,liberdade
3465721	Concórdia	concordia	Santa Catarina	Brasil	-27.2342	-52.0278	75167	
3465748	Conceição do Coité	conceicao do coite	Bahía	Brasil	-11.5639	-39.2828	67825	
3465880	Colorado	colorado	Río Grande del Sur	Brasil	-28.5239	-52.9942	3258	boa esperanca
3465927	Colombo	colombo	Paraná	Brasil	-25.2917	-49.2242	232212	
3465944	Colatina	colatina	Espírito Santo	Brasil	-19.5394	-40.6306	129301	
3465996	Victor Graeff	victor graeff	Río Grande del Sur	Brasil	-28.5617	-52.7465	2780	cochinho
3466005	Cocal do Sul	cocal do sul	Santa Catarina	Brasil	-28.5991	-49.3233	17240	cocal
3466046	Clevelândia	clevelandia	Paraná	Brasil	-26.4047	-52.3511	16450	
3466115	Ciríaco	ciriaco	Río Grande del Sur	Brasil	-28.3436	-51.8764	4149	ciniaco
3466165	Cidreira	cidreira	Río Grande del Sur	Brasil	-30.1811	-50.2056	17071	
3466174	Cianorte	cianorte	Paraná	Brasil	-23.6633	-52.6050	83816	
3466187	Chuí	chui	Río Grande del Sur	Brasil	-33.6911	-53.4567	6605	chuy,xui
3466196	Chopinzinho	chopinzinho	Paraná	Brasil	-25.8558	-52.5233	19167	chopim,chopin
3466241	Chiapetta	chiapetta	Río Grande del Sur	Brasil	-27.9228	-53.9414	3913	
3466259	Charrua	charrua	Río Grande del Sur	Brasil	-27.9522	-52.0150	2768	
3466261	Charqueadas	charqueadas	Río Grande del Sur	Brasil	-29.9547	-51.6253	35012	charqueada,pacencia,xarqueada,xarqueda
3466296	Chapecó	chapeco	Santa Catarina	Brasil	-27.0964	-52.6183	282648	xapeco
3466315	Chapada	chapada	Río Grande del Sur	Brasil	-28.0553	-53.0678	9540	ati acu
3466349	Céu Azul	ceu azul	Paraná	Brasil	-25.1467	-53.8486	11819	
3466394	Cerro Negro	cerro negro	Santa Catarina	Brasil	-27.7953	-50.8758	3317	serro negro
3466395	Cerro Largo	cerro largo	Río Grande del Sur	Brasil	-28.1486	-54.7381	13705	cerro azul
3466396	Cerro Grande do Sul	cerro grande do sul	Río Grande del Sur	Brasil	-30.5972	-51.7512	9178	cerro grande
3466402	Cerro Branco	cerro branco	Río Grande del Sur	Brasil	-29.6544	-52.9336	3802	
3466410	Cerrito	cerrito	Río Grande del Sur	Brasil	-31.8564	-52.8128	5808	
3466472	Centenário	centenario	Río Grande del Sur	Brasil	-27.7614	-51.9989	2721	
3466481	Celso Ramos	celso ramos	Santa Catarina	Brasil	-27.6344	-51.3364	2805	
3466489	Ceilândia	ceilandia		Brasil	-15.8091	-48.1310	287023	
3466537	Caxias do Sul	caxias do sul	Río Grande del Sur	Brasil	-29.1681	-51.1794	479599	caxias,caxius do sul
3466545	Caxambu do Sul	caxambu do sul	Santa Catarina	Brasil	-27.1603	-52.8809	4614	cachambu,caxambu
3466634	Catuípe	catuipe	Río Grande del Sur	Brasil	-28.2500	-54.0117	8674	cafuipe
3466687	Catanduvas	catanduvas	Santa Catarina	Brasil	-27.0706	-51.6617	10566	
3466688	Catanduvas	catanduvas	Paraná	Brasil	-25.2031	-53.1567	10167	
3466692	Catanduva	catanduva	San Pablo	Brasil	-21.1378	-48.9728	119275	
3466696	Catalão	catalao	Goiás	Brasil	-18.1658	-47.9464	114427	
3466698	Cataguases	cataguases	Minas Gerais	Brasil	-21.3892	-42.6967	66261	
3466704	Castro	castro	Paraná	Brasil	-24.7893	-50.0123	71809	
3466767	Caseiros	caseiros	Río Grande del Sur	Brasil	-28.2686	-51.6897	3000	
3466779	Cascavel	cascavel	Paraná	Brasil	-24.9558	-53.4553	368195	
3466803	Casca	casca	Río Grande del Sur	Brasil	-28.5611	-51.9783	9465	
3466923	Carlos Gomes	carlos gomes	Río Grande del Sur	Brasil	-27.7178	-51.9136	1368	
3466933	Carlos Barbosa	carlos barbosa	Río Grande del Sur	Brasil	-29.2975	-51.5036	30420	
3466954	Cariacica	cariacica	Espírito Santo	Brasil	-20.2639	-40.4200	376200	
3466978	Carazinho	carazinho	Río Grande del Sur	Brasil	-28.2839	-52.7864	62265	carasinho
3466988	Caratinga	caratinga	Minas Gerais	Brasil	-19.7897	-42.1392	90687	
3466998	Carapicuíba	carapicuiba	San Pablo	Brasil	-23.5227	-46.8350	386984	
3467081	Caraguatatuba	caraguatatuba	San Pablo	Brasil	-23.6203	-45.4131	123389	
3467119	Caraá	caraa	Río Grande del Sur	Brasil	-29.7900	-50.4350	7394	
3467197	Capivari	capivari	San Pablo	Brasil	-22.9950	-47.5078	50068	
3467261	Capinzal	capinzal	Santa Catarina	Brasil	-27.3436	-51.6119	23314	rio capinzal
3467316	Capela de Santana	capela de santana	Río Grande del Sur	Brasil	-29.7000	-51.3247	12064	azevedo,capela,capella
3467353	Capão do Leão	capao do leao	Río Grande del Sur	Brasil	-31.7633	-52.4839	25409	
3467362	Capão da Canoa	capao da canoa	Río Grande del Sur	Brasil	-29.7456	-50.0097	63594	capo da canoa
3467370	Capão Bonito do Sul	capao bonito do sul	Río Grande del Sur	Brasil	-28.1267	-51.3939	1733	
3467379	Capão Alto	capao alto	Santa Catarina	Brasil	-27.9369	-50.5119	2625	
3467400	Capanema	capanema	Paraná	Brasil	-25.6719	-53.8089	19148	
3467410	Canudos do Vale	canudos do vale	Río Grande del Sur	Brasil	-29.3226	-52.2378	1656	
3467452	Canoinhas	canoinhas	Santa Catarina	Brasil	-26.1772	-50.3900	55016	
3467467	Canoas	canoas	Río Grande del Sur	Brasil	-29.9178	-51.1836	328291	
3467512	Canguçu	cangucu	Río Grande del Sur	Brasil	-31.3950	-52.6756	56370	cangussu
3467530	Canela	canela	Río Grande del Sur	Brasil	-29.3562	-50.8136	45488	canella
3467538	Candiota	candiota	Río Grande del Sur	Brasil	-31.5581	-53.6725	9707	
3467543	Cândido Godói	candido godoi	Río Grande del Sur	Brasil	-27.9519	-54.7519	6294	
3467550	Candelária	candelaria	Río Grande del Sur	Brasil	-29.6692	-52.7889	28906	
3467551	Nova Candelária	nova candelaria	Río Grande del Sur	Brasil	-27.6105	-54.1062	3061	candelaria
3467555	Candeias	candeias	Bahía	Brasil	-12.6678	-38.5506	72382	
3467677	Campos Novos	campos novos	Santa Catarina	Brasil	-27.4017	-51.2250	36932	
3467684	Campos do Jordão	campos do jordao	San Pablo	Brasil	-22.7394	-45.5914	52405	
3467686	Campos Borges	campos borges	Río Grande del Sur	Brasil	-28.8861	-52.9986	3613	
3467693	Campos dos Goytacazes	campos dos goytacazes	Río de Janeiro	Brasil	-21.7523	-41.3304	483540	
3467707	Campo Novo	campo novo	Río Grande del Sur	Brasil	-27.6753	-53.8033	4975	campos novos
3467709	Quedas do Iguaçu	quedas do iguacu	Paraná	Brasil	-25.4530	-52.9046	30738	campo novo,campos novos,colonia campo novo
3467717	Campo Mourão	campo mourao	Paraná	Brasil	-24.0431	-52.3793	104122	
3467723	Campo Limpo Paulista	campo limpo paulista	San Pablo	Brasil	-23.2055	-46.7838	77632	
3467736	Campo Largo	campo largo	Paraná	Brasil	-25.4596	-49.5301	144504	
3467747	Campo Grande	campo grande	Mato Grosso del Sur	Brasil	-20.4428	-54.6464	906092	
3467760	Campo Formoso	campo formoso	Bahía	Brasil	-10.5075	-40.3214	71487	
3467763	Campo Erê	campo ere	Santa Catarina	Brasil	-26.3942	-53.0781	9623	campo faxinal,conceicao
3467791	Campo Bom	campo bom	Río Grande del Sur	Brasil	-29.6789	-51.0533	62886	
3467792	Campo Belo do Sul	campo belo do sul	Santa Catarina	Brasil	-27.8992	-50.7608	7257	antonio inacio,campo bello,campo belo
3467796	Campo Belo	campo belo	Minas Gerais	Brasil	-20.8972	-45.2772	54186	
3467861	Campinas do Sul	campinas do sul	Río Grande del Sur	Brasil	-27.7158	-52.6275	5284	campinas
3467865	Campinas	campinas	San Pablo	Brasil	-22.9056	-47.0608	1031554	
3467889	Campina das Missões	campina das missoes	Río Grande del Sur	Brasil	-27.9911	-54.8405	5882	campina
3467968	Camboriú	camboriu	Santa Catarina	Brasil	-27.0253	-48.6544	117324	
3467978	Cambé	cambe	Paraná	Brasil	-23.2758	-51.2783	110923	
3467984	Cambará do Sul	cambara do sul	Río Grande del Sur	Brasil	-29.0476	-50.1430	6361	cambara
3468002	Camargo	camargo	Río Grande del Sur	Brasil	-28.5872	-52.2019	2981	
3468014	Camaquã	camaqua	Río Grande del Sur	Brasil	-30.8511	-51.8122	66478	sao joao de camaquam
3468031	Camaçari	camacari	Bahía	Brasil	-12.6975	-38.3242	321636	
3468049	Calmon	calmon	Santa Catarina	Brasil	-26.5997	-51.0972	3443	calmom
3468100	Caldas Novas	caldas novas	Goiás	Brasil	-17.7443	-48.6279	98622	
3468158	Cajamar	cajamar	San Pablo	Brasil	-23.3561	-46.8769	92689	
3468215	Caieiras	caieiras	San Pablo	Brasil	-23.3642	-46.7406	102775	
3468225	Caiçara	caicara	Río Grande del Sur	Brasil	-27.2744	-53.4322	4836	
3468232	Caibaté	caibate	Río Grande del Sur	Brasil	-28.2878	-54.6383	4704	santa lucia
3468317	Caetité	caetite	Bahía	Brasil	-14.0694	-42.4750	52012	
3468345	Boa Vista do Cadeado	boa vista do cadeado	Río Grande del Sur	Brasil	-28.5775	-53.8138	2229	
3468356	Cacique Doble	cacique doble	Río Grande del Sur	Brasil	-27.7703	-51.6603	4603	cassique doble
3468376	Cachoeiro de Itapemirim	cachoeiro de itapemirim	Espírito Santo	Brasil	-20.8489	-41.1128	198342	
3468403	Cachoeirinha	cachoeirinha	Río Grande del Sur	Brasil	-29.9511	-51.0939	141503	
3468425	Cachoeiras de Macacu	cachoeiras de macacu	Río de Janeiro	Brasil	-22.4625	-42.6531	59303	
3468436	Cachoeira do Sul	cachoeira do sul	Río Grande del Sur	Brasil	-30.0392	-52.8939	80070	cachoeira
3468551	Cáceres	caceres	Mato Grosso	Brasil	-16.0706	-57.6789	89681	
3468553	Cacequi	cacequi	Río Grande del Sur	Brasil	-29.8836	-54.8250	11157	cacequy
3468560	Caçapava do Sul	cacapava do sul	Río Grande del Sur	Brasil	-30.5144	-53.4850	33548	cacapava
3468562	Caçapava	cacapava	San Pablo	Brasil	-23.1008	-45.7069	100071	
3468570	Caçador	cacador	Santa Catarina	Brasil	-26.7753	-51.0150	79313	rio cacador
3468615	Cabo Frio	cabo frio	Río de Janeiro	Brasil	-22.8872	-42.0262	238438	
3468704	Butiá	butia	Río Grande del Sur	Brasil	-30.1197	-51.9622	20952	butio
3468879	Brusque	brusque	Santa Catarina	Brasil	-27.0980	-48.9128	155307	
3468893	Brumado	brumado	Bahía	Brasil	-14.2036	-41.6653	70268	
3468904	Brochier	brochier	Río Grande del Sur	Brasil	-29.5453	-51.5861	4966	
3469049	Brazlândia	brazlandia		Brasil	-15.6794	-48.1967	55561	
3469058	Brasília	brasilia		Brasil	-15.7797	-47.9297	2207718	
3469092	Bragança Paulista	braganca paulista	San Pablo	Brasil	-22.9527	-46.5442	176811	
3469095	Braga	braga	Río Grande del Sur	Brasil	-27.6139	-53.7394	3268	
3469101	Braço do Trombudo	braco do trombudo	Santa Catarina	Brasil	-27.3578	-49.8856	4026	
3469115	Braço do Norte	braco do norte	Santa Catarina	Brasil	-28.2750	-49.1656	33773	
3469136	Botucatu	botucatu	San Pablo	Brasil	-22.8858	-48.4450	145155	
3469149	Bossoroca	bossoroca	Río Grande del Sur	Brasil	-28.7300	-54.9003	5890	bocoroca
3469194	Boqueirão do Leão	boqueirao do leao	Río Grande del Sur	Brasil	-29.3039	-52.4294	6247	boqueirao,boqueriao
3469365	Bom Sucesso do Sul	bom sucesso do sul	Paraná	Brasil	-26.0749	-52.8338	3202	bom sucesso
3469391	Bom Retiro do Sul	bom retiro do sul	Río Grande del Sur	Brasil	-29.6089	-51.9431	12294	bom retiro,inhandava
3469401	Bom Retiro	bom retiro	Santa Catarina	Brasil	-27.7993	-49.4895	8418	
3469416	Bom Princípio	bom principio	Río Grande del Sur	Brasil	-29.4889	-51.3533	13142	
3469428	Bom Jesus do Sul	bom jesus do sul	Paraná	Brasil	-26.1928	-53.5995	3980	bom jesus,bom jesus do barracao
3469437	Bom Jesus da Lapa	bom jesus da lapa	Bahía	Brasil	-13.2550	-43.4181	65550	
3469447	Bom Jesus	bom jesus	Río Grande del Sur	Brasil	-28.6678	-50.4167	11202	aparados da serra,itacolomi
3469448	Bom Jesus	bom jesus	Santa Catarina	Brasil	-26.7339	-52.3942	2777	
3469459	Bom Jardim da Serra	bom jardim da serra	Santa Catarina	Brasil	-28.3369	-49.6247	4026	bom jardim,cambajuva
3469516	Bom Despacho	bom despacho	Minas Gerais	Brasil	-19.7364	-45.2522	54377	
3469540	Boituva	boituva	San Pablo	Brasil	-23.2833	-47.6722	62170	
3469608	Bocaina do Sul	bocaina do sul	Santa Catarina	Brasil	-27.7444	-49.9444	3515	bocaina
3469661	Boa Vista do Buricá	boa vista do burica	Río Grande del Sur	Brasil	-27.6686	-54.1100	6966	ivagaci,santa teresinha,santa terezinha
3469968	Blumenau	blumenau	Santa Catarina	Brasil	-26.9194	-49.0661	361261	
3469974	Bituruna	bituruna	Paraná	Brasil	-26.1614	-51.5525	16400	santa barbara
3469989	Birigui	birigui	San Pablo	Brasil	-21.2886	-50.3400	123340	
3470003	Biguaçu	biguacu	Santa Catarina	Brasil	-27.4942	-48.6556	69486	
3470044	Betim	betim	Minas Gerais	Brasil	-19.9678	-44.1983	384000	
3470052	Bertioga	bertioga	San Pablo	Brasil	-23.8544	-46.1386	64723	
3470073	Bento Gonçalves	bento goncalves	Río Grande del Sur	Brasil	-29.1714	-51.5192	127977	
3470127	Belo Horizonte	belo horizonte	Minas Gerais	Brasil	-19.9208	-43.9378	2721564	
3470142	Belford Roxo	belford roxo	Río de Janeiro	Brasil	-22.7642	-43.3994	518384	
3470264	Bebedouro	bebedouro	San Pablo	Brasil	-20.9494	-48.4792	76373	
3470279	Bauru	bauru	San Pablo	Brasil	-22.3147	-49.0606	392947	
3470324	Batatais	batatais	San Pablo	Brasil	-20.8911	-47.5850	58402	
3470353	Barueri	barueri	San Pablo	Brasil	-23.5106	-46.8761	316473	
3470373	Barros Cassal	barros cassal	Río Grande del Sur	Brasil	-29.0933	-52.5828	9296	
3470451	Barretos	barretos	San Pablo	Brasil	-20.5572	-48.5678	126957	
3470583	Barreiras	barreiras	Bahía	Brasil	-12.1528	-44.9900	171634	
3470636	Barra Mansa	barra mansa	Río de Janeiro	Brasil	-22.5442	-44.1714	181679	
3470680	Barra do Rio Azul	barra do rio azul	Río Grande del Sur	Brasil	-27.4089	-52.4097	1696	rio azul
3470684	Barra do Ribeiro	barra do ribeiro	Río Grande del Sur	Brasil	-30.2911	-51.3011	12225	
3470687	Barra do Quaraí	barra do quarai	Río Grande del Sur	Brasil	-30.2072	-57.5547	4241	quarahim,quarai
3470691	Barra do Piraí	barra do pirai	Río de Janeiro	Brasil	-22.4700	-43.8256	100764	
3470709	Barra do Garças	barra do garcas	Mato Grosso	Brasil	-15.8900	-52.2567	61135	
3470759	Barracão	barracao	Río Grande del Sur	Brasil	-27.6717	-51.4606	4831	
3470761	Barracão	barracao	Paraná	Brasil	-26.2542	-53.6333	9759	barracon
3470821	Barra	barra	Bahía	Brasil	-11.0894	-43.1417	53910	
3470858	Barbacena	barbacena	Minas Gerais	Brasil	-21.2258	-43.7736	125317	
3470868	Barão do Triunfo	barao do triunfo	Río Grande del Sur	Brasil	-30.3883	-51.7336	5889	colonia barao do triumpho
3470877	Barão de Cotegipe	barao de cotegipe	Río Grande del Sur	Brasil	-27.6208	-52.3797	7144	cotegipe
3470887	Barão	barao	Río Grande del Sur	Brasil	-29.3769	-51.4956	6461	
3470918	Bandeirante	bandeirante	Santa Catarina	Brasil	-26.7686	-53.6383	3144	bandeirantes
3471038	Balneário Rincão	balneario rincao	Santa Catarina	Brasil	-28.8321	-49.2366	15981	balneario de rincao,balneario do rincao,rincao
3471039	Balneário Camboriú	balneario camboriu	Santa Catarina	Brasil	-26.9906	-48.6347	139155	camboriu
3471135	Novo Barreiro	novo barreiro	Río Grande del Sur	Brasil	-27.9082	-53.1122	4272	baireiro
3471196	Bagé	bage	Río Grande del Sur	Brasil	-31.3314	-54.1069	121335	baje
3471291	Avaré	avare	San Pablo	Brasil	-23.0986	-48.9258	92805	
3471303	São José dos Ausentes	sao jose dos ausentes	Río Grande del Sur	Brasil	-28.7481	-50.0636	4172	ausentes
3471312	Áurea	aurea	Río Grande del Sur	Brasil	-27.6972	-52.0494	3396	princesa isabel,princesa izabel
3471333	Pontão	pontao	Río Grande del Sur	Brasil	-28.0591	-52.6777	3296	ati mirim
3471335	Atibaia	atibaia	San Pablo	Brasil	-23.1169	-46.5503	158647	
3471374	Assis	assis	San Pablo	Brasil	-22.6617	-50.4122	104858	
3471383	Arvorezinha	arvorezinha	Río Grande del Sur	Brasil	-28.8722	-52.1753	10423	arvoresinha
3471393	Arujá	aruja	San Pablo	Brasil	-23.3961	-46.3208	91157	
3471395	Artur Nogueira	artur nogueira	San Pablo	Brasil	-22.5731	-47.1725	55340	
3471417	Arroio Trinta	arroio trinta	Santa Catarina	Brasil	-26.9328	-51.3392	3556	
3471422	Arroio Grande	arroio grande	Río Grande del Sur	Brasil	-32.2375	-53.0869	17558	federacao
3471424	Arroio do Tigre	arroio do tigre	Río Grande del Sur	Brasil	-29.3328	-53.0933	13413	tigre
3471425	Arroio dos Ratos	arroio dos ratos	Río Grande del Sur	Brasil	-30.0772	-51.7292	14177	
3471427	Balneário Arroio do Silva	balneario arroio do silva	Santa Catarina	Brasil	-28.9869	-49.4173	15820	arroio do silva
3471428	Arroio do Meio	arroio do meio	Río Grande del Sur	Brasil	-29.4011	-51.9450	21958	gaspar martins
3471429	Imigrante	imigrante	Río Grande del Sur	Brasil	-29.3544	-51.7779	3080	arroio da seca
3471485	Armazém	armazem	Santa Catarina	Brasil	-28.2619	-49.0175	8834	capivari,capivary
3471691	Araxá	araxa	Minas Gerais	Brasil	-19.5933	-46.9406	118786	
3471697	Araucária	araucaria	Paraná	Brasil	-25.5931	-49.4103	162247	
3471710	Aratiba	aratiba	Río Grande del Sur	Brasil	-27.3942	-52.3003	6483	rio novo
3471715	Araruama	araruama	Río de Janeiro	Brasil	-22.8728	-42.3431	137906	
3471718	Araricá	ararica	Río Grande del Sur	Brasil	-29.6136	-50.9250	8525	joao correa,joao correia
3471758	Araras	araras	San Pablo	Brasil	-22.3569	-47.3842	135744	
3471766	Araraquara	araraquara	San Pablo	Brasil	-21.7944	-48.1756	168468	
3471772	Araranguá	ararangua	Santa Catarina	Brasil	-28.9357	-49.4954	71922	campinas
3471798	Arapongas	arapongas	Paraná	Brasil	-23.4194	-51.4244	124838	
3471824	Arambaré	arambare	Río Grande del Sur	Brasil	-30.9150	-51.4978	4112	fazenda santa rita,paraguacu
3471830	Araguari	araguari	Minas Gerais	Brasil	-18.6472	-48.1872	117808	
3471848	Aracruz	aracruz	Espírito Santo	Brasil	-19.8203	-40.2733	94765	
3471859	Araçatuba	aracatuba	San Pablo	Brasil	-21.2089	-50.4328	208415	
3471872	Aracaju	aracaju	Sergipe	Brasil	-10.9111	-37.0717	664908	
3471887	Arabutã	arabuta	Santa Catarina	Brasil	-27.1603	-52.1417	4378	maua
3471910	Apucarana	apucarana	Paraná	Brasil	-23.5508	-51.4608	134910	
3471981	Antônio Prado	antonio prado	Río Grande del Sur	Brasil	-28.8583	-51.2828	13045	
3472092	Anta Gorda	anta gorda	Río Grande del Sur	Brasil	-28.9703	-52.0047	5957	
3472128	Anitápolis	anitapolis	Santa Catarina	Brasil	-27.9019	-49.1286	3267	annitapolis
3472129	Anita Garibaldi	anita garibaldi	Santa Catarina	Brasil	-27.6892	-51.1300	8285	garibaldi
3472177	Angra dos Reis	angra dos reis	Río de Janeiro	Brasil	-23.0067	-44.3181	179120	
3472218	Angelina	angelina	Santa Catarina	Brasil	-27.5686	-48.9853	5358	anjelina
3472247	André da Rocha	andre da rocha	Río Grande del Sur	Brasil	-28.6306	-51.5717	1135	
3472248	Andradina	andradina	San Pablo	Brasil	-20.8961	-51.3794	57202	
3472254	Andradas	andradas	Minas Gerais	Brasil	-22.0681	-46.5692	57202	
3472276	Anchieta	anchieta	Santa Catarina	Brasil	-26.5344	-53.3314	5943	
3472287	Anápolis	anapolis	Goiás	Brasil	-16.3267	-48.9528	319587	
3472304	Ampére	ampere	Paraná	Brasil	-25.9150	-53.4728	19620	
3472311	Amparo	amparo	San Pablo	Brasil	-22.7011	-46.7644	68008	
3472343	Americana	americana	San Pablo	Brasil	-22.7392	-47.3314	246655	
3472379	Amaral Ferrador	amaral ferrador	Río Grande del Sur	Brasil	-30.8783	-52.2575	5310	abolicao,patrocinio,sao jose,sao jose do patrocinio
3472398	Nova Alvorada	nova alvorada	Río Grande del Sur	Brasil	-28.6769	-52.1666	0	alvorada
3472472	Alto Bela Vista	alto bela vista	Santa Catarina	Brasil	-27.4575	-51.8789	1856	bela vista,bella vista
3472475	Alto Alegre	alto alegre	Río Grande del Sur	Brasil	-28.7739	-52.9906	1800	
3472508	Alpestre	alpestre	Río Grande del Sur	Brasil	-27.2489	-53.0350	7117	
3472517	Almirante Tamandaré do Sul	almirante tamandare do sul	Río Grande del Sur	Brasil	-28.1136	-52.9122	1969	abate,tamandare
3472518	Almirante Tamandaré	almirante tamandare	Paraná	Brasil	-25.3247	-49.3100	119825	
3472585	Alfredo Wagner	alfredo wagner	Santa Catarina	Brasil	-27.7003	-49.3336	10481	barracao
3472603	Alfenas	alfenas	Minas Gerais	Brasil	-21.4292	-45.9472	78970	
3472627	Alegria	alegria	Río Grande del Sur	Brasil	-27.8328	-54.0614	3651	
3472638	Alegrete	alegrete	Río Grande del Sur	Brasil	-29.7831	-55.7919	73028	
3472680	Alecrim	alecrim	Río Grande del Sur	Brasil	-27.6550	-54.7639	6123	
3472766	Alagoinhas	alagoinhas	Bahía	Brasil	-12.1356	-38.4192	161196	
3472791	Ajuricaba	ajuricaba	Río Grande del Sur	Brasil	-28.2394	-53.7708	6720	
3472831	Agudo	agudo	Río Grande del Sur	Brasil	-29.6453	-53.2400	16041	
3472871	Águas de Chapecó	aguas de chapeco	Santa Catarina	Brasil	-27.0703	-52.9867	6036	chapeco
3472890	Água Santa	agua santa	Río Grande del Sur	Brasil	-28.1769	-52.0339	3912	
3472898	Água Rasa	agua rasa	Minas Gerais	Brasil	-20.4333	-45.1667	80484	
3473008	Água Doce	agua doce	Santa Catarina	Brasil	-26.9978	-51.5561	6508	
3473204	Aceguá	acegua	Río Grande del Sur	Brasil	-31.8653	-54.1672	4170	
3473252	Abelardo Luz	abelardo luz	Santa Catarina	Brasil	-26.5647	-52.3283	17392	registro
3473255	Abdon Batista	abdon batista	Santa Catarina	Brasil	-27.6111	-51.0225	2598	
3473365	Villa Libertad	villa libertad	San José	Uruguay	-34.6500	-56.6000	0	
3473663	Botafogo	botafogo	Río de Janeiro	Brasil	-22.9509	-43.1823	82890	
3473789	Ciudad Vieja	ciudad vieja	Montevideo	Uruguay	-34.9083	-56.2083	0	cidade velha
3473964	Guaíba	guaiba	Río Grande del Sur	Brasil	-30.1139	-51.3250	98239	
3474574	Palmas	palmas	Tocantins	Brasil	-10.1675	-48.3277	306296	
3478366	Pranchita	pranchita	Paraná	Brasil	-26.0197	-53.7403	5737	
3479329	Paraíso do Tocantins	paraiso do tocantins	Tocantins	Brasil	-10.1761	-48.8667	52360	
3480740	Guernica	guernica	Buenos Aires	Argentina	-34.9162	-58.3811	0	
3480812	Puntas de Valdéz	puntas de valdez	San José	Uruguay	-34.5855	-56.7010	1491	
3480814	El Dorado	el dorado	Canelones	Uruguay	-34.6983	-56.2175	0	
3480817	Abayuba	abayuba	Montevideo	Uruguay	-34.7642	-56.2139	924	
3480818	Cap. Juan A. Artigas	cap juan a artigas	Canelones	Uruguay	-34.7625	-56.0206	0	
3480819	Villa García	villa garcia	Montevideo	Uruguay	-34.7811	-56.0533	0	
3480820	Colonia Nicolich	colonia nicolich	Canelones	Uruguay	-34.8152	-56.0243	8902	
3480821	Villa Don Bosco	villa don bosco	Montevideo	Uruguay	-34.8031	-56.0858	0	
3480822	Barra de Carrasco	barra de carrasco	Canelones	Uruguay	-34.8772	-56.0297	5410	
3480823	Carrasco	carrasco	Montevideo	Uruguay	-34.8853	-56.0606	0	
3480825	Pajas Blancas	pajas blancas	Montevideo	Uruguay	-34.8017	-56.3342	2000	
3661944	Tefé	tefe	Amazonas	Brasil	-3.3684	-64.7205	79278	
3662075	Tabatinga	tabatinga	Amazonas	Brasil	-4.2312	-69.9386	67182	
3662342	São Gabriel da Cachoeira	sao gabriel da cachoeira	Amazonas	Brasil	-0.1181	-67.0853	51795	
3662574	Rio Branco	rio branco	Acre	Brasil	-9.9747	-67.8100	419452	
3662762	Porto Velho	porto velho	Rondonia	Brasil	-8.7619	-63.9039	548952	
3663503	Manicoré	manicore	Amazonas	Brasil	-5.8092	-61.3003	57405	
3663517	Manaus	manaus	Amazonas	Brasil	-3.1019	-60.0250	2219580	manaos
3663529	Manacapuru	manacapuru	Amazonas	Brasil	-3.2997	-60.6206	111751	
3664078	Humaitá	humaita	Amazonas	Brasil	-7.5165	-63.0311	56144	
3664464	Cruzeiro do Sul	cruzeiro do sul	Acre	Brasil	-7.6276	-72.6776	89072	
3664539	Coari	coari	Amazonas	Brasil	-4.0850	-63.1414	85910	
3664980	Boa Vista	boa vista	Roraima	Brasil	2.8197	-60.6733	419652	
3665199	Ariquemes	ariquemes	Rondonia	Brasil	-9.9133	-63.0408	96833	
3832260	Yerba Buena	yerba buena	Tucumán	Argentina	-26.8130	-65.2954	50783	
3832388	Winifreda	winifreda	La Pampa	Argentina	-36.2264	-64.2339	2902	
3832398	Wenceslao Escalante	wenceslao escalante	Córdoba	Argentina	-33.1717	-62.7693	1549	escalante,medanos de las canas
3832602	Villa Valeria	villa valeria	Córdoba	Argentina	-34.3414	-64.9207	2525	
3832603	Villa Urquiza	villa urquiza	Entre Ríos	Argentina	-31.6476	-60.3752	1566	
3832605	Villa Unión	villa union	Santiago del Estero	Argentina	-29.4136	-62.7904	0	union
3832607	Villa Tulumba	villa tulumba	Córdoba	Argentina	-30.3955	-64.1223	1161	tulumba
3832608	Villa Trinidad	villa trinidad	Santa Fe	Argentina	-30.2152	-61.8763	2945	
3832631	Villa Rumipal	villa rumipal	Córdoba	Argentina	-32.1894	-64.4792	1922	rumipal
3832648	Villa Reducción	villa reduccion	Córdoba	Argentina	-33.2011	-63.8623	1467	reduccion
3832658	Villa Ojo de Agua	villa ojo de agua	Santiago del Estero	Argentina	-29.5028	-63.6950	5832	ojo de agua
3832662	Villa Nueva	villa nueva	Córdoba	Argentina	-32.4329	-63.2481	25961	
3832669	Villa Mugueta	villa mugueta	Santa Fe	Argentina	-33.3113	-61.0551	2789	mugueta
3832676	Villa Minetti	villa minetti	Santa Fe	Argentina	-28.6223	-61.6272	6022	
3832694	Villa María	villa maria	Córdoba	Argentina	-32.4075	-63.2402	92453	
3832705	Villa de las Rosas	villa de las rosas	Córdoba	Argentina	-31.9471	-65.0521	2535	las rosas,villa las rosas
3832715	Villa Iris	villa iris	Buenos Aires	Argentina	-38.1717	-63.2355	1824	
3832719	Villa Huidobro	villa huidobro	Córdoba	Argentina	-34.8383	-64.5869	5155	canada verde
3832729	Villa Giardino	villa giardino	Córdoba	Argentina	-31.0503	-64.4968	4679	
3832733	Villa General Mitre	villa general mitre	Santiago del Estero	Argentina	-29.1417	-62.6546	3605	general mitre,pinto
3832734	Villa General Belgrano	villa general belgrano	Córdoba	Argentina	-31.9783	-64.5563	5888	
3832756	Villa Dolores	villa dolores	Córdoba	Argentina	-31.9450	-65.1903	28009	dolores
3832759	Villa de Soto	villa de soto	Córdoba	Argentina	-30.8552	-64.9850	7303	soto
3832761	Villa de María	villa de maria	Córdoba	Argentina	-29.9065	-63.7226	6035	rio seco
3832763	Villa del Totoral	villa del totoral	Córdoba	Argentina	-30.8167	-63.7167	7110	totoral
3832765	Villa del Rosario	villa del rosario	Córdoba	Argentina	-31.5542	-63.5356	17496	villa de rosario
3832769	Villa del Dique	villa del dique	Córdoba	Argentina	-32.1763	-64.4569	2829	villa de dique,villa dique
3832773	Villa Cura Brochero	villa cura brochero	Córdoba	Argentina	-31.7064	-65.0186	4707	transito,transito de san alberto
3832778	Villa Constitución	villa constitucion	Santa Fe	Argentina	-33.2279	-60.3299	44271	villa constituicao
3832779	Villa Concepción del Tío	villa concepcion del tio	Córdoba	Argentina	-31.3221	-62.8140	1585	concepcion,villa concepcion
3832783	Chañar Ladeado	chanar ladeado	Santa Fe	Argentina	-33.3252	-62.0372	5639	chanar ladeador,villa chanar ladeado
3832791	Villa Carlos Paz	villa carlos paz	Córdoba	Argentina	-31.4183	-64.4901	69451	
3832793	Villa Cañás	villa canas	Santa Fe	Argentina	-34.0041	-61.6069	9328	
3832797	Villa Berthet	villa berthet	Chaco	Argentina	-27.2857	-60.4158	12029	
3832805	Villa Atamisqui	villa atamisqui	Santiago del Estero	Argentina	-28.4964	-63.8173	2683	atamisqui
3832806	Villa Ascasubi	villa ascasubi	Córdoba	Argentina	-32.1627	-63.8924	2081	ascasubi
3832811	Villa Ángela	villa angela	Chaco	Argentina	-27.5768	-60.7111	43511	
3832917	Vicuña Mackenna	vicuna mackenna	Córdoba	Argentina	-33.9182	-64.3907	8994	mackenna
3832934	Victoria	victoria	Entre Ríos	Argentina	-32.6184	-60.1548	25139	
3832957	Viamonte	viamonte	Córdoba	Argentina	-33.7461	-63.0974	1598	general viamonte
3832959	Viale	viale	Entre Ríos	Argentina	-31.8682	-60.0076	8939	
3833027	Vera	vera	Santa Fe	Argentina	-29.4599	-60.2131	19797	jobson
3833062	Venado Tuerto	venado tuerto	Santa Fe	Argentina	-33.7458	-61.9671	72340	
3833112	Veinticinco de Mayo	25 de mayo	Buenos Aires	Argentina	-35.4325	-60.1716	23814	
3833140	Vedia	vedia	Buenos Aires	Argentina	-34.4979	-61.5423	9595	
3833211	Valle Hermoso	valle hermoso	Córdoba	Argentina	-31.1120	-64.4811	5486	
3833367	Ushuaia	ushuaia	Tierra del Fuego	Argentina	-54.8108	-68.3159	56825	
3833391	Uriburu	uriburu	La Pampa	Argentina	-36.5070	-63.8621	1200	
3833412	Unquillo	unquillo	Córdoba	Argentina	-31.2372	-64.3118	15369	
3833435	Umberto I	umberto i	Santa Fe	Argentina	-30.8682	-61.3481	5379	humberio i,humberto i,humberto primo,umberto primo
3833463	Ucacha	ucacha	Córdoba	Argentina	-33.0318	-63.5067	4747	
3833773	Tres Lomas	tres lomas	Buenos Aires	Argentina	-36.4591	-62.8624	8405	jose m blanco,jose maria blanco
3833794	Tres Isletas	tres isletas	Chaco	Argentina	-26.3407	-60.4321	24747	
3833859	Tres Arroyos	tres arroyos	Buenos Aires	Argentina	-38.3769	-60.2756	52199	
3833871	Tres Algarrobos	tres algarrobos	Buenos Aires	Argentina	-35.1956	-62.7742	2993	
3833875	Trenque Lauquen	trenque lauquen	Buenos Aires	Argentina	-35.9733	-62.7328	39975	t lauquen
3833880	Trenel	trenel	La Pampa	Argentina	-35.6983	-64.1333	3426	
3833883	Trelew	trelew	Chubut	Argentina	-43.2490	-65.3050	97915	
3833995	Totoras	totoras	Santa Fe	Argentina	-32.5847	-61.1676	9587	santa teresa
3834048	Tostado	tostado	Santa Fe	Argentina	-29.2327	-61.7687	16448	
3834184	Tornquist	tornquist	Buenos Aires	Argentina	-38.1013	-62.2229	7508	
3834251	Toledo	toledo	Córdoba	Argentina	-31.5538	-64.0074	3046	
3834310	Toay	toay	La Pampa	Argentina	-36.6739	-64.3798	17151	
3834339	Tío Pujio	tio pujio	Córdoba	Argentina	-32.2875	-63.3549	2383	
3834397	Tilisarao	tilisarao	San Luis	Argentina	-32.7313	-65.2914	5478	
3834459	Ticino	ticino	Córdoba	Argentina	-32.6933	-63.4365	1895	
3834601	Tartagal	tartagal	Salta	Argentina	-22.5168	-63.8056	60819	
3834647	Tapalqué	tapalque	Buenos Aires	Argentina	-36.3562	-60.0251	9408	tapalquen
3834665	Tancacha	tancacha	Córdoba	Argentina	-32.2375	-63.9798	5184	
3834961	Suncho Corral	suncho corral	Santiago del Estero	Argentina	-27.9320	-63.4302	6087	suncha corral
3834971	Sunchales	sunchales	Santa Fe	Argentina	-30.9448	-61.5597	18757	
3834985	Sumampa	sumampa	Santiago del Estero	Argentina	-29.3824	-63.4768	4812	
3835021	Suardi	suardi	Santa Fe	Argentina	-30.5345	-61.9605	7172	
3835300	Sierra de la Ventana	sierra de la ventana	Buenos Aires	Argentina	-38.1381	-61.7952	1819	sierra de la ventana villa la arcadia
3835351	Serrano	serrano	Córdoba	Argentina	-34.4716	-63.5382	2670	
3835388	Selva	selva	Santiago del Estero	Argentina	-29.7682	-62.0475	0	
3835402	Seguí	segui	Entre Ríos	Argentina	-31.9565	-60.1278	3646	
3835582	Sebastián Elcano	sebastian elcano	Córdoba	Argentina	-30.1604	-63.5924	2042	
3835691	Saturnino María Laspiur	saturnino maria laspiur	Córdoba	Argentina	-31.7035	-62.4835	2316	santa maria laspiur,saturnino m laspiur,saturnio m laspiuro
3835695	Sastre	sastre	Santa Fe	Argentina	-31.7667	-61.8287	5521	
3835793	Santo Tomé	santo tome	Santa Fe	Argentina	-31.6627	-60.7653	59072	
3835866	Santiago Temple	santiago temple	Córdoba	Argentina	-31.3860	-63.4196	2358	sagrado temple
3835869	Santiago del Estero	santiago del estero	Santiago del Estero	Argentina	-27.8005	-64.2629	252192	ciudad de santiago del estero
3835921	Santa Sylvina	santa sylvina	Chaco	Argentina	-27.8315	-61.1360	9040	santa silvina
3835938	Santa Rosa de Río Primero	santa rosa de rio primero	Córdoba	Argentina	-31.1535	-63.3994	6788	santa rosa,santa rosa de rio 1,villa santa rosa
3835941	Santa Rosa del Conlara	santa rosa del conlara	San Luis	Argentina	-32.3428	-65.2051	4489	santa rosa
3835943	Santa Rosa de Calamuchita	santa rosa de calamuchita	Córdoba	Argentina	-32.0644	-64.5396	9504	santa rosa,santa rosa de calamuchito
3835994	Santa Rosa	santa rosa	La Pampa	Argentina	-36.6162	-64.2899	102860	ciudad de santa rosa,santa rosa de toay
3835998	Santa Rosa de Calchines	santa rosa de calchines	Santa Fe	Argentina	-31.4207	-60.3334	5693	calchines,santa rosa
3836170	Jovita	jovita	Córdoba	Argentina	-34.5189	-63.9440	4059	santa magdalena
3836194	Santa Lucía	santa lucia	San Juan	Argentina	-31.5405	-68.4979	62697	
3836277	Santa Fe	santa fe	Santa Fe	Argentina	-31.6488	-60.7087	391164	ciudad de santa fe,santa fe de la vera cruz
3836284	Santa Eufemia	santa eufemia	Córdoba	Argentina	-33.1762	-63.2829	2179	
3836564	San Salvador de Jujuy	san salvador de jujuy	Jujuy	Argentina	-24.1928	-65.2934	257970	
3836620	San Ramón de la Nueva Orán	san ramon de la nueva oran	Salta	Argentina	-23.1370	-64.3243	86867	
3836669	San Rafael	san rafael	Mendoza	Argentina	-34.6153	-68.3324	118009	
3836772	San Pedro de Jujuy	san pedro de jujuy	Jujuy	Argentina	-24.2313	-64.8661	58430	
3836846	San Nicolás de los Arroyos	san nicolas de los arroyos	Buenos Aires	Argentina	-33.3342	-60.2108	134217	san nicolas
3836873	San Miguel de Tucumán	san miguel de tucuman	Tucumán	Argentina	-26.8160	-65.2105	548866	tucuman
3836992	San Martín	san martin	Mendoza	Argentina	-33.0834	-68.4731	82549	
3837008	San Marcos Sierra	san marcos sierra	Córdoba	Argentina	-30.7834	-64.6408	3355	san marcos
3837056	San Luis	san luis	San Luis	Argentina	-33.2914	-66.3247	169947	ciudad de san luis
3837097	San Lorenzo	san lorenzo	Santa Fe	Argentina	-32.7434	-60.7361	0	
3837124	San Justo	san justo	Santa Fe	Argentina	-30.7899	-60.5928	21809	
3837213	San Juan	san juan	San Juan	Argentina	-31.5373	-68.5257	109123	ciudad de san juan
3837232	San José del Rincón	san jose del rincon	Santa Fe	Argentina	-31.6043	-60.5676	13996	
3837239	San José de la Dormida	san jose de la dormida	Córdoba	Argentina	-30.3563	-63.9504	5727	
3837441	San Jorge	san jorge	Santa Fe	Argentina	-31.8971	-61.8599	16873	
3837576	San Guillermo	san guillermo	Santa Fe	Argentina	-30.3590	-61.9168	8691	
3837625	San Francisco del Chañar	san francisco del chanar	Córdoba	Argentina	-29.7883	-63.9441	2067	san francisco de chanar
3837675	San Francisco	san francisco	Córdoba	Argentina	-31.4250	-62.0840	59062	
3837702	Catamarca	catamarca	Catamarca	Argentina	-28.4696	-65.7852	159139	san fernando del valle de catamarca
3837823	San Cristóbal	san cristobal	Santa Fe	Argentina	-30.3104	-61.2349	14286	
3837855	San Carlos de Bolívar	san carlos de bolivar	Buenos Aires	Argentina	-36.2307	-61.1157	31618	bolivar
3837857	San Carlos Centro	san carlos centro	Santa Fe	Argentina	-31.7286	-61.0919	10465	
3837893	San Carlos Minas	san carlos minas	Córdoba	Argentina	-31.1764	-65.1025	1215	san carlos
3837943	San Bernardo	san bernardo	Chaco	Argentina	-27.2867	-60.7129	11101	
3837956	San Benito	san benito	Entre Ríos	Argentina	-31.7828	-60.4395	6771	
3837960	San Basilio	san basilio	Córdoba	Argentina	-33.4979	-64.3148	2882	
3837987	San Antonio de Litín	san antonio de litin	Córdoba	Argentina	-32.2135	-62.6313	1240	capilla de san antonio,san antonio
3838174	San Agustín	san agustin	Córdoba	Argentina	-31.9768	-64.3740	2870	
3838194	Samuhú	samuhu	Chaco	Argentina	-27.5191	-60.3941	2223	samuhi
3838201	Sampacho	sampacho	Córdoba	Argentina	-33.3845	-64.7227	7238	
3838227	Salto	salto	Buenos Aires	Argentina	-34.2918	-60.2545	34034	m ugarte,marcelino ugarte
3838233	Salta	salta	Salta	Argentina	-24.8065	-65.4200	520683	ciudad de salta
3838235	Salsipuedes	salsipuedes	Córdoba	Argentina	-31.1379	-64.2928	6411	
3838237	Salsacate	salsacate	Córdoba	Argentina	-31.3184	-65.0900	1205	
3838241	Salliqueló	salliquelo	Buenos Aires	Argentina	-36.7515	-62.9591	8456	
3838456	Sachayoj	sachayoj	Santiago del Estero	Argentina	-26.6757	-61.8138	2777	
3838460	Sacanta	sacanta	Córdoba	Argentina	-31.6634	-63.0479	2791	
3838506	Rufino	rufino	Santa Fe	Argentina	-34.2624	-62.7113	18361	
3838583	Rosario	rosario	Santa Fe	Argentina	-32.9468	-60.6393	948312	
3838638	Roldán	roldan	Santa Fe	Argentina	-32.8985	-60.9068	12468	
3838650	Rojas	rojas	Buenos Aires	Argentina	-34.1977	-60.7337	22106	
3838793	Río Tercero	rio tercero	Córdoba	Argentina	-32.1767	-64.1129	53389	
3838797	Río Segundo	rio segundo	Córdoba	Argentina	-31.6501	-63.9117	22171	
3838823	Río Primero	rio primero	Córdoba	Argentina	-31.3339	-63.6186	11574	
3838854	Río Grande	rio grande	Tierra del Fuego	Argentina	-53.7877	-67.7097	52681	
3838859	Río Gallegos	rio gallegos	Santa Cruz	Argentina	-51.6253	-69.2523	95796	
3838874	Río Cuarto	rio cuarto	Córdoba	Argentina	-33.1304	-64.3527	157010	ciudad de rio cuarto
3839262	Recreo	recreo	Santa Fe	Argentina	-31.4908	-60.7330	12798	
3839282	Realicó	realico	La Pampa	Argentina	-35.0382	-64.2463	8172	
3839381	Rancul	rancul	La Pampa	Argentina	-35.0678	-64.6842	3699	jardon
3839444	Ramallo	ramallo	Buenos Aires	Argentina	-33.4851	-60.0063	29964	
3839479	Rafaela	rafaela	Santa Fe	Argentina	-31.2528	-61.4908	88713	
3839490	Quitilipi	quitilipi	Chaco	Argentina	-26.8708	-60.2154	32083	
3839516	Alfredo Demarchi	alfredo demarchi	Buenos Aires	Argentina	-35.2924	-61.4057	1853	facundo quiroga,quiroga
3839565	Quimilí	quimili	Santiago del Estero	Argentina	-27.6461	-62.4166	10959	
3839588	Quilino	quilino	Córdoba	Argentina	-30.2142	-64.4994	4534	villa quilino
3839668	Quemú Quemú	quemu quemu	La Pampa	Argentina	-36.0548	-63.5659	4075	
3839982	Punta Alta	punta alta	Buenos Aires	Argentina	-38.8805	-62.0750	64244	
3840092	Puerto Madryn	puerto madryn	Chubut	Argentina	-42.7685	-65.0383	64555	
3840253	Puán	puan	Buenos Aires	Argentina	-37.5481	-62.7683	5383	
3840300	Presidencia Roque Sáenz Peña	presidencia roque saenz pena	Chaco	Argentina	-26.7909	-60.4413	81879	presidente roque saenz pena,roque saenz pena
3840470	Pozo del Molle	pozo del molle	Córdoba	Argentina	-32.0213	-62.9193	5429	
3840762	Porteña	portena	Córdoba	Argentina	-31.0141	-62.0620	4624	
3840885	Plottier	plottier	Neuquén	Argentina	-38.9667	-68.2333	52291	
3841035	Piquillín	piquillin	Córdoba	Argentina	-31.3008	-63.7585	1170	piquilin
3841149	Pilar	pilar	Córdoba	Argentina	-31.6813	-63.8824	18455	
3841159	Pigüé	pigue	Buenos Aires	Argentina	-37.6026	-62.4084	15905	piguee
3841490	Pergamino	pergamino	Buenos Aires	Argentina	-33.8910	-60.5746	91399	
3841493	Pérez Millán	perez millan	Buenos Aires	Argentina	-33.7702	-60.0938	5137	p millan
3841500	Pérez	perez	Santa Fe	Argentina	-32.9984	-60.7679	24436	
3841614	Pellegrini	pellegrini	Buenos Aires	Argentina	-36.2672	-63.1652	6213	carlos pellegrini
3841679	Pehuajó	pehuajo	Buenos Aires	Argentina	-35.8108	-61.8990	36507	
3841908	Pasco	pasco	Córdoba	Argentina	-32.7468	-63.3416	1072	
3841912	Pascanas	pascanas	Córdoba	Argentina	-33.1246	-63.0402	2567	
3841937	Parera	parera	La Pampa	Argentina	-35.1468	-64.5023	3675	
3841956	Paraná	parana	Entre Ríos	Argentina	-31.7327	-60.5290	247139	
3842142	Pampa del Infierno	pampa del infierno	Chaco	Argentina	-26.5035	-61.1765	8176	
3842559	Oro Verde	oro verde	Entre Ríos	Argentina	-31.8246	-60.5163	2548	
3842593	Ordoñez	ordonez	Córdoba	Argentina	-32.8411	-62.8659	2328	general ordonez
3842621	Oncativo	oncativo	Córdoba	Argentina	-31.9134	-63.6821	14551	
3842662	Oliva	oliva	Córdoba	Argentina	-32.0382	-63.5706	12890	olivia
3842670	Olavarría	olavarria	Buenos Aires	Argentina	-36.8938	-60.3232	89721	
3842796	Obispo Trejo	obispo trejo	Córdoba	Argentina	-30.7812	-63.4101	1911	san antonio
3842881	Nueve de Julio	nueve de julio	Buenos Aires	Argentina	-35.4439	-60.8846	42098	9 de julio
3843007	Nono	nono	Córdoba	Argentina	-31.7972	-65.0026	2408	
3843026	Noetinger	noetinger	Córdoba	Argentina	-32.3660	-62.3072	4508	
3843123	Neuquén	neuquen	Neuquén	Argentina	-38.9508	-68.0592	231198	ciudad de neuquen
3843407	Naschel	naschel	San Luis	Argentina	-32.9166	-65.3753	3157	
3843436	Napenay	napenay	Chaco	Argentina	-26.7299	-60.6174	3056	
3843619	Morteros	morteros	Córdoba	Argentina	-30.7107	-62.0071	20558	
3843647	Morrison	morrison	Córdoba	Argentina	-32.5948	-62.8346	3245	
3843788	Monte Vera	monte vera	Santa Fe	Argentina	-31.5182	-60.6784	6737	
3843830	Monte Maíz	monte maiz	Córdoba	Argentina	-33.2042	-62.6005	6920	monte maize
3843843	Monte Hermoso	monte hermoso	Buenos Aires	Argentina	-38.9825	-61.2947	7844	balneario monte hermoso
3843871	Montecristo	montecristo	Córdoba	Argentina	-31.3414	-63.9453	13458	monte cristo
3843881	Monte Buey	monte buey	Córdoba	Argentina	-32.9165	-62.4564	5497	
3844159	Miramar	miramar	Córdoba	Argentina	-30.9151	-62.6750	1979	
3844229	Mina Clavero	mina clavero	Córdoba	Argentina	-31.7294	-65.0050	6855	
3844267	Miguel Riglos	miguel riglos	La Pampa	Argentina	-36.8537	-63.6886	2385	m riglos
3844377	Merlo	merlo	San Luis	Argentina	-32.3429	-65.0140	11159	ciudad villa de merlo,villa de merlo
3844421	Mendoza	mendoza	Mendoza	Argentina	-32.8895	-68.8458	114893	ciudad de mendoza
3844459	Melincué	melincue	Santa Fe	Argentina	-33.6609	-61.4565	0	san urbano,urbano
3844609	Mechita	mechita	Buenos Aires	Argentina	-35.0700	-60.4075	1461	
3844679	Mattaldi	mattaldi	Córdoba	Argentina	-34.4820	-64.1719	1714	mataldi
3844759	Marull	marull	Córdoba	Argentina	-30.9939	-62.8254	1765	kilometro 267
3844818	María Teresa	maria teresa	Santa Fe	Argentina	-34.0122	-61.9144	3767	m teresa
3844899	Marcos Juárez	marcos juarez	Córdoba	Argentina	-32.6978	-62.1067	24226	
3845073	Malvinas Argentinas	malvinas argentinas	Córdoba	Argentina	-31.3819	-64.0554	8628	
3845202	Malagueño	malagueno	Córdoba	Argentina	-31.4674	-64.3590	9364	
3845330	Machagai	machagai	Chaco	Argentina	-26.9262	-60.0485	28070	
3845344	Macachín	macachin	La Pampa	Argentina	-37.1370	-63.6667	5493	
3845365	Luque	luque	Córdoba	Argentina	-31.6477	-63.3451	7034	
3845549	Los Telares	los telares	Santiago del Estero	Argentina	-28.9851	-63.4504	2032	
3845575	Los Surgentes	los surgentes	Córdoba	Argentina	-32.9847	-62.0220	2804	
3846080	Los Juríes	los juries	Santiago del Estero	Argentina	-28.4629	-62.1102	3212	
3846175	Los Frentones	los frentones	Chaco	Argentina	-26.4071	-61.4128	6610	los frontones
3846236	Los Cóndores	los condores	Córdoba	Argentina	-32.3200	-64.2786	2720	condores
3846258	Los Cocos	los cocos	Córdoba	Argentina	-30.9255	-64.5025	1035	
3846610	Lonquimay	lonquimay	La Pampa	Argentina	-36.4664	-63.6236	1672	pueblo quintana
3846864	Lincoln	lincoln	Buenos Aires	Argentina	-34.8682	-61.5293	32773	
3846991	Leones	leones	Córdoba	Argentina	-32.6583	-62.2977	9971	peron
3847482	La Toma	la toma	San Luis	Argentina	-33.0535	-65.6225	6663	cuatro de junio
3847516	La Tigra	la tigra	Chaco	Argentina	-27.1105	-60.5879	4505	
3847613	Las Varillas	las varillas	Córdoba	Argentina	-31.8704	-62.7197	18631	
3847617	Las Varas	las varas	Córdoba	Argentina	-31.8025	-62.6167	1017	
3847836	Las Rosas	las rosas	Santa Fe	Argentina	-32.4755	-61.5774	12793	los rosas
3847911	Las Perdices	las perdices	Córdoba	Argentina	-32.6990	-63.7047	4615	
3847933	Las Parejas	las parejas	Santa Fe	Argentina	-32.6848	-61.5164	11317	
3848242	Las Junturas	las junturas	Córdoba	Argentina	-31.8316	-63.4506	1541	
3848343	Las Higueras	las higueras	Córdoba	Argentina	-33.0939	-64.2882	5282	
3848687	Las Breñas	las brenas	Chaco	Argentina	-27.0882	-61.0822	26955	
3848863	Las Acequias	las acequias	Córdoba	Argentina	-33.2806	-63.9761	2116	las acequitas,las arequias
3848950	La Rioja	la rioja	La Rioja	Argentina	-29.4133	-66.8564	178872	ciudad de la rioja
3849205	La Puerta	la puerta	Córdoba	Argentina	-30.8928	-63.2546	2770	
3849300	Laprida	laprida	Buenos Aires	Argentina	-37.5442	-60.8010	9320	
3849388	La Playosa	la playosa	Córdoba	Argentina	-32.0993	-63.0318	2376	
3849557	La Para	la para	Córdoba	Argentina	-30.8923	-62.9988	3021	
3849980	La Maruja	la maruja	La Pampa	Argentina	-35.6738	-64.9402	1389	
3850920	Laguna Paiva	laguna paiva	Santa Fe	Argentina	-31.3067	-60.6606	12250	reynaldo cullen
3850929	Laguna Larga	laguna larga	Córdoba	Argentina	-31.7757	-63.8004	7854	
3851072	La Granja	la granja	Córdoba	Argentina	-31.0086	-64.2679	2406	
3851181	La Francia	la francia	Córdoba	Argentina	-31.4064	-62.6333	3503	
3851331	La Falda	la falda	Córdoba	Argentina	-31.0932	-64.4845	15112	
3851798	La Cumbre	la cumbre	Córdoba	Argentina	-30.9823	-64.4907	7235	
3851993	La Clotilde	la clotilde	Chaco	Argentina	-27.1777	-60.6304	3625	
3852125	La Cesira	la cesira	Córdoba	Argentina	-33.9536	-62.9774	1140	
3852279	La Carlota	la carlota	Córdoba	Argentina	-33.4201	-63.2975	11490	
3852374	La Calera	la calera	Córdoba	Argentina	-31.3458	-64.3385	24796	
3852468	Laboulaye	laboulaye	Córdoba	Argentina	-34.1269	-63.3908	19908	
3852480	Laborde	laborde	Córdoba	Argentina	-33.1548	-62.8574	5492	las liebres
3853330	Justo Daract	justo daract	San Luis	Argentina	-33.8606	-65.1822	9680	justo daraet
3853331	Justiniano Posse	justiniano posse	Córdoba	Argentina	-32.8834	-62.6797	7406	j posse
3853354	Junín	junin	Buenos Aires	Argentina	-34.5939	-60.9464	87509	
3853447	Juan Bautista Alberdi	juan bautista alberdi	Buenos Aires	Argentina	-34.4385	-61.8121	3491	alberdi,j b alberdi,juan b alberdi
3853510	Jesús María	jesus maria	Córdoba	Argentina	-30.9815	-64.0942	36343	
3853562	James Craik	james craik	Córdoba	Argentina	-32.1615	-63.4679	4560	
3853592	Jacinto Aráuz	jacinto arauz	La Pampa	Argentina	-38.0855	-63.4303	2773	j arauz
3853616	Italó	italo	Córdoba	Argentina	-34.7920	-63.7813	1139	
3853643	Isla Verde	isla verde	Córdoba	Argentina	-33.2389	-62.4034	4245	
3853745	Intendente Alvear	intendente alvear	La Pampa	Argentina	-35.2347	-63.5921	8295	
3853748	Inriville	inriville	Córdoba	Argentina	-32.9441	-62.2298	3778	
3853783	Ingeniero Luiggi	ingeniero luiggi	La Pampa	Argentina	-35.3885	-64.4674	4671	
3853923	Idiazabal	idiazabal	Córdoba	Argentina	-32.8126	-63.0325	1567	ideazabal
3853974	Huinca Renancó	huinca renanco	Córdoba	Argentina	-34.8413	-64.3746	8637	
3854008	Huerta Grande	huerta grande	Córdoba	Argentina	-31.0752	-64.4906	5630	
3854093	Huanchillas	huanchillas	Córdoba	Argentina	-33.6666	-63.6365	1020	huanchilla
3854318	Hersilia	hersilia	Santa Fe	Argentina	-30.0038	-61.8387	3000	
3854325	Herrera	herrera	Santiago del Estero	Argentina	-28.4829	-63.0662	0	
3854331	Hernando	hernando	Córdoba	Argentina	-32.4278	-63.7335	10486	
3854334	Hernández	hernandez	Entre Ríos	Argentina	-32.3375	-60.0310	1801	
3854336	Hermoso Campo	hermoso campo	Chaco	Argentina	-27.6101	-61.3442	7435	
3854359	Henderson	henderson	Buenos Aires	Argentina	-36.2982	-61.7186	9781	
3854360	Helvecia	helvecia	Santa Fe	Argentina	-31.1007	-60.0881	0	
3854493	Guatraché	guatrache	La Pampa	Argentina	-37.6707	-63.5358	5271	
3854494	Guatimozín	guatimozin	Córdoba	Argentina	-33.4637	-62.4382	2524	
3854604	Guaminí	guamini	Buenos Aires	Argentina	-37.0138	-62.4186	3001	
3854704	Gregoria Pérez de Denis	gregoria perez de denis	Santa Fe	Argentina	-28.2270	-61.5271	1560	
3854895	Granadero Baigorria	granadero baigorria	Santa Fe	Argentina	-32.8568	-60.7175	32427	granadero baigorrio,paganini
3854985	Gobernador Gálvez	gobernador galvez	Santa Fe	Argentina	-33.0302	-60.6405	74650	galvez,villa gobernador galvez
3854990	Candioti	candioti	Santa Fe	Argentina	-31.4008	-60.7485	1018	gobernador candioti,gobernador candiotti,gobernador candoti
3855031	Germania	germania	Buenos Aires	Argentina	-34.5770	-62.0478	1554	mayor j orellano
3855041	General Villegas	general villegas	Buenos Aires	Argentina	-35.0326	-63.0148	22474	
3855043	Los Toldos	los toldos	Buenos Aires	Argentina	-35.0000	-61.0387	17752	general viamonte
3855056	General San Martín	general san martin	La Pampa	Argentina	-37.9789	-63.6035	2846	jose de san martin,villa alba
3855065	General Roca	general roca	Río Negro	Argentina	-39.0333	-67.5833	73212	ciudad de general roca
3855066	General Roca	general roca	Córdoba	Argentina	-32.7309	-61.9158	2597	
3855067	General Ramírez	general ramirez	Entre Ríos	Argentina	-32.1772	-60.2017	8614	ramirez,villa ramirez
3855072	General Pinto	general pinto	Buenos Aires	Argentina	-34.7643	-61.8915	0	general pintos
3855074	General Pinedo	general pinedo	Chaco	Argentina	-27.3253	-61.2810	15741	
3855075	General Pico	general pico	La Pampa	Argentina	-35.6593	-63.7579	66805	pico
3855092	General Manuel J. Campos	general manuel j campos	La Pampa	Argentina	-37.4614	-63.5858	1016	general m j campos,general manuel campos
3855098	General Levalle	general levalle	Córdoba	Argentina	-34.0072	-63.9233	5492	
3855104	General La Madrid	general la madrid	Buenos Aires	Argentina	-37.2467	-61.2631	9400	
3855120	General Daniel Cerri	general daniel cerri	Buenos Aires	Argentina	-38.7194	-62.3953	7704	cuatreros,general cerri,general d cerri,port cuatreros
3855124	General Cabrera	general cabrera	Córdoba	Argentina	-32.8105	-63.8721	10351	cabrera
3855131	General Baldissera	general baldissera	Córdoba	Argentina	-33.1220	-62.3036	2133	colonia general baldissera
3855133	General Arenales	general arenales	Buenos Aires	Argentina	-34.3034	-61.3071	0	arenales
3855138	General Alvear	general alvear	Buenos Aires	Argentina	-36.0217	-60.0145	9209	
3855199	Garza	garza	Santiago del Estero	Argentina	-28.1529	-63.5389	0	garsa
3855237	Gancedo	gancedo	Chaco	Argentina	-27.4887	-61.6754	3737	
3855244	Gálvez	galvez	Santa Fe	Argentina	-32.0296	-61.2210	18374	
3855302	Funes	funes	Santa Fe	Argentina	-32.9157	-60.8100	14750	
3855357	Freyre	freyre	Córdoba	Argentina	-31.1646	-62.0963	7630	freire
3855370	Fray Luis A. Beltrán	fray luis a beltran	Santa Fe	Argentina	-32.7912	-60.7282	14390	borghi,fray luis beltran
3855377	Franck	franck	Santa Fe	Argentina	-31.5875	-60.9390	6292	
3855433	Fortín Olavarría	fortin olavarria	Buenos Aires	Argentina	-35.7026	-63.0239	1386	finca olavarria,olavarria
3855554	Firmat	firmat	Santa Fe	Argentina	-33.4594	-61.4832	18294	
3855719	Etruria	etruria	Córdoba	Argentina	-32.9394	-63.2474	3788	
3856022	Esperanza	esperanza	Santa Fe	Argentina	-31.4496	-60.9315	35885	esperanca
3856235	Embalse	embalse	Córdoba	Argentina	-32.2068	-64.4006	15900	
3856236	Embajador Martini	embajador martini	La Pampa	Argentina	-35.3873	-64.2828	1298	
3856436	El Trébol	el trebol	Santa Fe	Argentina	-32.1986	-61.7021	10871	
3856496	El Tío	el tio	Córdoba	Argentina	-31.3854	-62.8282	1510	
3858088	Elena	elena	Córdoba	Argentina	-32.5716	-64.3948	2815	
3858909	El Arañado	el aranado	Córdoba	Argentina	-31.7430	-62.8897	1395	
3859036	Eduardo Castex	eduardo castex	La Pampa	Argentina	-35.9161	-64.2956	10125	castex,e castex
3859296	Doblas	doblas	La Pampa	Argentina	-37.1505	-64.0115	1860	
3859384	Diamante	diamante	Entre Ríos	Argentina	-32.0671	-60.6427	19545	
3859409	Devoto	devoto	Córdoba	Argentina	-31.4017	-62.3062	5597	
3859429	Despeñaderos	despenaderos	Córdoba	Argentina	-31.8143	-64.2949	5645	
3859500	Del Campillo	del campillo	Córdoba	Argentina	-34.3759	-64.4965	3155	
3859512	Deán Funes	dean funes	Córdoba	Argentina	-30.4250	-64.3527	20164	
3859522	Darregueira	darregueira	Buenos Aires	Argentina	-37.6893	-63.1611	6221	darragueira
3859535	Dalmacio Vélez	dalmacio velez	Córdoba	Argentina	-32.6086	-63.5834	1344	d velez,d velez sarsfield,dalmacio velez sarsfield
3859538	Daireaux	daireaux	Buenos Aires	Argentina	-36.6002	-61.7500	13914	caseros
3859828	Cruz del Eje	cruz del eje	Córdoba	Argentina	-30.7264	-64.8039	28166	
3859839	Cruz Alta	cruz alta	Córdoba	Argentina	-33.0080	-61.8083	6862	
3859904	Crespo	crespo	Entre Ríos	Argentina	-32.0308	-60.3062	18296	
3859951	Costasacate	costasacate	Córdoba	Argentina	-31.6482	-63.7596	1288	costa sacate
3859965	Cosquín	cosquin	Córdoba	Argentina	-31.2452	-64.4657	19070	
3859974	Corzuela	corzuela	Chaco	Argentina	-26.9514	-60.9704	10470	
3860079	Corralito	corralito	Córdoba	Argentina	-32.0237	-64.1920	1873	
3860129	Corral de Bustos	corral de bustos	Córdoba	Argentina	-33.2838	-62.1858	9882	
3860164	Coronel Suárez	coronel suarez	Buenos Aires	Argentina	-37.4586	-61.9329	32525	
3860174	Coronel Pringles	coronel pringles	Buenos Aires	Argentina	-37.9857	-61.3504	21555	pringles
3860178	Coronel Moldes	coronel moldes	Córdoba	Argentina	-33.6220	-64.5970	8104	moldes
3860197	Coronel Du Graty	coronel du graty	Chaco	Argentina	-27.6822	-60.9044	9140	
3860199	Coronel Dorrego	coronel dorrego	Buenos Aires	Argentina	-38.7187	-61.2885	11850	dorrego
3860208	Coronel Baigorria	coronel baigorria	Córdoba	Argentina	-32.8486	-64.3597	1334	
3860217	Coronda	coronda	Santa Fe	Argentina	-31.9736	-60.9194	16975	cordona
3860259	Córdoba	cordoba	Córdoba	Argentina	-31.4065	-64.1885	2106734	ciudad de cordoba,cordova
3860419	Concepción del Bermejo	concepcion del bermejo	Chaco	Argentina	-26.6004	-60.9462	5830	
3860431	Concarán	concaran	San Luis	Argentina	-32.5608	-65.2445	4530	concoran,dolores,villa dolores
3860443	Comodoro Rivadavia	comodoro rivadavia	Chubut	Argentina	-45.8626	-67.4940	140850	
3860730	Colonia San Bartolomé	colonia san bartolome	Córdoba	Argentina	-31.5279	-62.7237	1104	san bartolome
3860757	La Tordilla	la tordilla	Córdoba	Argentina	-31.2365	-63.0611	1138	colonia la tordilla
3860791	Colonia Dora	colonia dora	Santiago del Estero	Argentina	-28.6004	-62.9524	2406	
3860801	Colonia Caroya	colonia caroya	Córdoba	Argentina	-31.0220	-64.0617	24197	caroya
3860811	Colonia Barón	colonia baron	La Pampa	Argentina	-36.1536	-63.8552	3317	
3860828	Colón	colon	Buenos Aires	Argentina	-33.8971	-61.0994	26067	
3861056	Cipolletti	cipolletti	Río Negro	Argentina	-38.9339	-67.9903	95524	
3861059	Cintra	cintra	Córdoba	Argentina	-32.3064	-62.6517	1054	
3861297	Chorotis	chorotis	Chaco	Argentina	-27.9163	-61.4033	1445	
3861344	Chivilcoy	chivilcoy	Buenos Aires	Argentina	-34.8969	-60.0191	65575	
3861416	Chimbas	chimbas	San Juan	Argentina	-31.4931	-68.5326	73829	
3861595	Chazón	chazon	Córdoba	Argentina	-33.0788	-63.2764	1010	
3861666	Charras	charras	Córdoba	Argentina	-33.0237	-64.0458	1001	
3861678	Charata	charata	Chaco	Argentina	-27.2179	-61.1874	27813	charatas
3861953	Chacabuco	chacabuco	Buenos Aires	Argentina	-34.6420	-60.4712	46440	
3862100	Ceres	ceres	Santa Fe	Argentina	-29.8811	-61.9452	13063	
3862222	Cavanagh	cavanagh	Córdoba	Argentina	-33.4776	-62.3391	1150	
3862251	Catriló	catrilo	La Pampa	Argentina	-36.4067	-63.4233	3743	
3862320	Juan José Castelli	juan jose castelli	Chaco	Argentina	-25.9466	-60.6201	36588	castelli,colonia castelli,j j castelli
3862351	Casilda	casilda	Santa Fe	Argentina	-33.0446	-61.1642	32002	
3862515	Carrilobo	carrilobo	Córdoba	Argentina	-31.8735	-63.1175	1522	
3862575	Carnerillo	carnerillo	Córdoba	Argentina	-32.9147	-64.0237	1575	
3862600	Carlos Tejedor	carlos tejedor	Buenos Aires	Argentina	-35.3916	-62.4198	6671	c tejedor,tejedor
3862607	Carlos Casares	carlos casares	Buenos Aires	Argentina	-35.6225	-61.3655	19397	antonio maya,c casares
3862634	Carhué	carhue	Buenos Aires	Argentina	-37.1795	-62.7600	0	adolfo alsina
3862655	Carcarañá	carcarana	Santa Fe	Argentina	-32.8570	-61.1511	15619	
3862738	Capitán Bermúdez	capitan bermudez	Santa Fe	Argentina	-32.8226	-60.7185	27060	juan ortiz,villa cassini
3862761	Capilla del Monte	capilla del monte	Córdoba	Argentina	-30.8607	-64.5253	9085	
3862883	Canals	canals	Córdoba	Argentina	-33.5622	-62.8851	8343	
3862971	Cañada de Luque	canada de luque	Córdoba	Argentina	-30.7352	-63.7240	1054	
3862981	Cañada de Gómez	canada de gomez	Santa Fe	Argentina	-32.8203	-61.3951	36000	ciudad de gomez,ciudad evita
3863095	Campo Largo	campo largo	Chaco	Argentina	-26.8003	-60.8390	10743	
3863314	Camilo Aldao	camilo aldao	Córdoba	Argentina	-33.1267	-62.0947	4895	aldao,c aldao,caldao
3863377	Caleufú	caleufu	La Pampa	Argentina	-35.5945	-64.5587	2184	
3863379	Caleta Olivia	caleta olivia	Santa Cruz	Argentina	-46.4479	-67.5227	56310	
3863419	Calchaquí	calchaqui	Santa Fe	Argentina	-29.8884	-60.2840	10221	luis d abreu
3863814	Buena Esperanza	buena esperanza	San Luis	Argentina	-34.7579	-65.2536	2531	b esperanza
3863821	Hipólito Bouchard	hipolito bouchard	Córdoba	Argentina	-34.7239	-63.5073	1756	buchardo
3863833	Brinkmann	brinkmann	Córdoba	Argentina	-30.8665	-62.0431	11241	brinkman
3863882	Bragado	bragado	Buenos Aires	Argentina	-35.1156	-60.4896	38794	
3864274	Berrotarán	berrotaran	Córdoba	Argentina	-32.4496	-64.3880	6446	
3864285	Bernardo Larroudé	bernardo larroude	La Pampa	Argentina	-35.0265	-63.5820	1619	b larroude,benjamin larroude,larroude
3864331	Bell Ville	bell ville	Córdoba	Argentina	-32.6302	-62.6888	35105	
3864830	Banderaló	banderalo	Buenos Aires	Argentina	-35.0148	-63.3757	1424	
3864847	Bandera	bandera	Santiago del Estero	Argentina	-28.8881	-62.2690	0	
3864887	Claromecó	claromeco	Buenos Aires	Argentina	-38.8575	-60.0729	2442	balneario claromeco
3864888	Balnearia	balnearia	Córdoba	Argentina	-31.0129	-62.6654	6747	
3865086	Bahía Blanca	bahia blanca	Buenos Aires	Argentina	-38.7176	-62.2655	299101	
3865186	Avia Terai	avia terai	Chaco	Argentina	-26.6867	-60.7280	6821	
3865375	Arrufo	arrufo	Santa Fe	Argentina	-30.2331	-61.7284	2190	arruto
3865385	Arroyo Seco	arroyo seco	Santa Fe	Argentina	-33.1536	-60.5117	20620	aguirre,posta de san martin
3865413	Arroyo Cabral	arroyo cabral	Córdoba	Argentina	-32.4914	-63.4004	2727	
3865424	Arroyito	arroyito	Córdoba	Argentina	-31.4192	-63.0508	19577	
3865436	Arrecifes	arrecifes	Buenos Aires	Argentina	-34.0631	-60.1026	30397	bartolome mitre
3865449	Armstrong	armstrong	Santa Fe	Argentina	-32.7849	-61.6032	11181	
3865474	Arias	arias	Córdoba	Argentina	-33.6404	-62.4027	6928	
3865580	Arata	arata	La Pampa	Argentina	-35.6390	-64.3562	1202	
3865585	Aranguren	aranguren	Entre Ríos	Argentina	-32.2431	-60.1607	1581	
3865742	Anguil	anguil	La Pampa	Argentina	-36.5258	-64.0101	2099	
3865840	Añatuya	anatuya	Santiago del Estero	Argentina	-28.4602	-62.8335	20261	unatuya
3865888	Florentino Ameghino	florentino ameghino	Buenos Aires	Argentina	-34.8441	-62.4670	9099	
3866028	Altos de Chipión	altos de chipion	Córdoba	Argentina	-30.9572	-62.3384	2032	
3866102	Alto Alegre	alto alegre	Córdoba	Argentina	-32.3447	-62.8832	1021	
3866161	Alta Italia	alta italia	La Pampa	Argentina	-35.3344	-64.1171	1481	
3866163	Alta Gracia	alta gracia	Córdoba	Argentina	-31.6498	-64.4297	40384	
3866214	Alpachiri	alpachiri	La Pampa	Argentina	-37.3768	-63.7732	2138	
3866237	Almafuerte	almafuerte	Córdoba	Argentina	-32.1923	-64.2557	10534	
3866268	Alicia	alicia	Córdoba	Argentina	-31.9388	-62.4643	3307	
3866353	Alejo Ledesma	alejo ledesma	Córdoba	Argentina	-33.6051	-62.6239	3310	a ledesma,ledesma
3866356	Alejandro Roca	alejandro roca	Córdoba	Argentina	-33.3528	-63.7168	4724	alejandro
3866415	Alberti	alberti	Buenos Aires	Argentina	-35.0316	-60.2803	9254	
3866667	Agua de Oro	agua de oro	Córdoba	Argentina	-31.0622	-64.3006	1553	
3866923	Adolfo Gonzáles Chaves	adolfo gonzales chaves	Buenos Aires	Argentina	-38.0324	-60.0994	0	general juan d peron,gonzalez chaves
3866935	Adelia María	adelia maria	Córdoba	Argentina	-33.6322	-64.0210	6434	
3866959	Achiras	achiras	Córdoba	Argentina	-33.1769	-64.9944	2173	
3868121	Viña del Mar	vina del mar	Valparaíso	Chile	-33.0246	-71.5518	334248	
3868192	Villa Alemana	villa alemana	Valparaíso	Chile	-33.0482	-71.3729	97320	
3868626	Valparaíso	valparaiso	Valparaíso	Chile	-33.0360	-71.6296	282448	
3868707	Valdivia	valdivia	Los Ríos	Chile	-39.8142	-73.2459	133419	
3869657	Tomé	tome	Biobío	Chile	-36.6176	-72.9559	53219	
3870011	Temuco	temuco	La Araucanía	Chile	-38.7363	-72.5974	238129	
3870282	Talcahuano	talcahuano	Biobío	Chile	-36.7249	-73.1168	150499	
3870294	Talca	talca	Maule	Chile	-35.4232	-71.6497	197479	
3870306	Talagante	talagante	Región Metropolitana	Chile	-33.6639	-70.9273	57323	
3871336	Santiago	santiago	Región Metropolitana	Chile	-33.4569	-70.6483	4837295	santiago de chile
3872255	San Felipe	san felipe	Valparaíso	Chile	-32.7498	-70.7258	59294	
3872348	San Bernardo	san bernardo	Región Metropolitana	Chile	-33.5922	-70.6996	249858	
3872395	San Antonio	san antonio	Valparaíso	Chile	-33.5947	-71.6075	87675	
3873454	Renca	renca	Región Metropolitana	Chile	-33.4019	-70.7062	147151	
3873775	Rancagua	rancagua	O'Higgins	Chile	-34.1691	-70.7405	212695	
3874096	Quilpué	quilpue	Valparaíso	Chile	-33.0475	-71.4425	130263	
3874119	Quillota	quillota	Valparaíso	Chile	-32.8834	-71.2488	67779	
3874212	Quilicura	quilicura	Región Metropolitana	Chile	-33.3680	-70.7139	210410	
3874787	Punta Arenas	punta arenas	Magallanes	Chile	-53.1628	-70.9092	117430	
3874960	Puerto Montt	puerto montt	Los Lagos	Chile	-41.4693	-72.9424	245902	
3875024	Puente Alto	puente alto	Región Metropolitana	Chile	-33.6117	-70.5758	568106	
3876682	Peñalolén	penalolen	Región Metropolitana	Chile	-33.4684	-70.5341	241599	
3876685	Peñaflor	penaflor	Región Metropolitana	Chile	-33.6063	-70.8765	85671	
3877739	Paine	paine	Región Metropolitana	Chile	-33.8080	-70.7411	72759	villa alegre de paine
3877793	Padre Las Casas	padre las casas	La Araucanía	Chile	-38.7608	-72.5982	72892	
3877794	Padre Hurtado	padre hurtado	Región Metropolitana	Chile	-33.5684	-70.8058	63250	
3877918	Ovalle	ovalle	Coquimbo	Chile	-30.6011	-71.1990	77138	
3877949	Osorno	osorno	Los Lagos	Chile	-40.5740	-73.1335	135773	
3880107	Melipilla	melipilla	Región Metropolitana	Chile	-33.6891	-71.2153	63100	
3880980	Maipú	maipu	Región Metropolitana	Chile	-33.5142	-70.7651	503635	
3882428	Los Ángeles	los angeles	Biobío	Chile	-37.4697	-72.3537	125430	ciudad de los anjeles
3882434	Los Andes	los andes	Valparaíso	Chile	-32.8337	-70.5983	63009	
3883167	Linares	linares	Maule	Chile	-35.8467	-71.5931	69535	
3884373	La Serena	la serena	Coquimbo	Chile	-29.9059	-71.2501	154521	
3885273	Lampa	lampa	Región Metropolitana	Chile	-33.2863	-70.8756	102234	
3886405	La Calera	la calera	Valparaíso	Chile	-32.7868	-71.1980	50221	
3887127	Iquique	iquique	Tarapacá	Chile	-20.2133	-70.1503	199587	
3887781	Hualpén	hualpen	Biobío	Chile	-36.7891	-73.1017	86639	
3892870	Curicó	curico	Maule	Chile	-34.9828	-71.2394	102438	
3893532	Coronel	coronel	Biobío	Chile	-37.0339	-73.1402	107759	
3893629	Coquimbo	coquimbo	Coquimbo	Chile	-29.9533	-71.3395	161317	
3893656	Copiapó	copiapo	Atacama	Chile	-27.3674	-70.3322	129280	
3893894	Concepción	concepcion	Biobío	Chile	-36.8270	-73.0498	223574	
3894242	Colina	colina	Región Metropolitana	Chile	-33.2044	-70.6747	146207	
3895088	Chillán	chillan	Ñuble	Chile	-36.6066	-72.1034	150396	
3895138	Chiguayante	chiguayante	Biobío	Chile	-36.9256	-73.0284	84718	
3897347	Calama	calama	Antofagasta	Chile	-22.4567	-68.9237	166334	
3897774	Buin	buin	Región Metropolitana	Chile	-33.7326	-70.7428	63419	
3899361	Arica	arica	Arica y Parinacota	Chile	-18.4755	-70.3006	241653	
3899539	Antofagasta	antofagasta	Antofagasta	Chile	-23.6509	-70.3975	401096	
3899887	Alto Hospicio	alto hospicio	Tarapacá	Chile	-20.2687	-70.1049	142086	
3924679	Vilhena	vilhena	Rondonia	Brasil	-12.7406	-60.1458	109651	
3925033	Ji Paraná	ji parana	Rondonia	Brasil	-10.8853	-61.9517	140101	
3925040	Jaru	jaru	Rondonia	Brasil	-10.4389	-62.4664	50591	
3925212	Cacoal	cacoal	Rondonia	Brasil	-11.4386	-61.4472	85893	
6316283	Boa Vista do Incra	boa vista do incra	Río Grande del Sur	Brasil	-28.8178	-53.3875	2271	
6316298	Açailândia	acailandia	Maranhão	Brasil	-4.9467	-47.5047	110611	
6316310	Agrolândia	agrolandia	Santa Catarina	Brasil	-27.4117	-49.8256	10990	
6316311	Agronômica	agronomica	Santa Catarina	Brasil	-27.2650	-49.7111	6055	
6316327	Águas Frias	aguas frias	Santa Catarina	Brasil	-26.8800	-52.8592	2839	
6316328	Águas Lindas de Goiás	aguas lindas de goias	Goiás	Brasil	-15.7619	-48.2817	245352	
6316329	Águas Mornas	aguas mornas	Santa Catarina	Brasil	-27.6939	-48.8236	6743	
6316359	Alto Feliz	alto feliz	Río Grande del Sur	Brasil	-29.3919	-51.3122	3072	
6316385	Ametista do Sul	ametista do sul	Río Grande del Sur	Brasil	-27.3606	-53.1817	7650	
6316406	Aparecida de Goiânia	aparecida de goiania	Goiás	Brasil	-16.8233	-49.2439	527796	
6316442	Arroio do Padre	arroio do padre	Río Grande del Sur	Brasil	-31.4414	-52.4239	2599	
6316443	Arroio do Sal	arroio do sal	Río Grande del Sur	Brasil	-29.5514	-49.8889	11057	
6316447	Arvoredo	arvoredo	Santa Catarina	Brasil	-27.0744	-52.4558	2510	
6316455	Atalanta	atalanta	Santa Catarina	Brasil	-27.4200	-49.7811	3227	
6316463	Aurora	aurora	Santa Catarina	Brasil	-27.3150	-49.6375	6780	
6316487	Balneário Gaivota	balneario gaivota	Santa Catarina	Brasil	-29.1567	-49.5794	15669	
6316500	Barra Bonita	barra bonita	Santa Catarina	Brasil	-26.6544	-53.4400	1668	
6316508	Barra do Guarita	barra do guarita	Río Grande del Sur	Brasil	-27.1919	-53.7100	3161	
6316515	Barra Funda	barra funda	Río Grande del Sur	Brasil	-27.9231	-53.0392	2498	
6316545	Bela Vista da Caroba	bela vista da caroba	Paraná	Brasil	-25.8811	-53.6647	4031	
6316556	Belmonte	belmonte	Santa Catarina	Brasil	-26.8414	-53.5756	2658	
6316559	Benjamin Constant do Sul	benjamin constant do sul	Río Grande del Sur	Brasil	-27.5100	-52.5978	2082	
6316573	Boa Esperança do Iguaçu	boa esperanca do iguacu	Paraná	Brasil	-25.6358	-53.2122	2455	
6316582	Boa Vista da Aparecida	boa vista da aparecida	Paraná	Brasil	-25.4356	-53.4081	7924	
6316583	Boa Vista das Missões	boa vista das missoes	Río Grande del Sur	Brasil	-27.6631	-53.3142	1933	
6316588	Boa Vista do Sul	boa vista do sul	Río Grande del Sur	Brasil	-29.3508	-51.6758	2779	
6316604	Bom Jesus do Oeste	bom jesus do oeste	Santa Catarina	Brasil	-26.6897	-53.0983	2187	
6316611	Bom Progresso	bom progresso	Río Grande del Sur	Brasil	-27.5436	-53.8658	2096	
6316653	Breu Branco	breu branco	Pará	Brasil	-4.0009	-49.5068	67332	
6316697	Caibi	caibi	Santa Catarina	Brasil	-27.0717	-53.2478	6304	
6316717	Campestre da Serra	campestre da serra	Río Grande del Sur	Brasil	-28.7947	-51.0928	3242	
6316786	Capitão	capitao	Río Grande del Sur	Brasil	-29.2689	-51.9894	2921	
6316790	Capitão Leônidas Marques	capitao leonidas marques	Paraná	Brasil	-25.4792	-53.6142	14648	
6316793	Capivari de Baixo	capivari de baixo	Santa Catarina	Brasil	-28.4447	-48.9578	23975	
6316794	Capivari do Sul	capivari do sul	Río Grande del Sur	Brasil	-30.1450	-50.5147	3991	
6316854	Cerro Grande	cerro grande	Río Grande del Sur	Brasil	-27.6061	-53.1667	2379	
6316863	Chapadão do Lageado	chapadao do lageado	Santa Catarina	Brasil	-27.5906	-49.5539	2950	
6316869	Chuvisca	chuvisca	Río Grande del Sur	Brasil	-30.7575	-51.9778	4597	
6316915	Coqueiro Baixo	coqueiro baixo	Río Grande del Sur	Brasil	-29.1786	-52.0900	1290	
6316918	Cordilheira Alta	cordilheira alta	Santa Catarina	Brasil	-26.9844	-52.6033	4781	
6316921	Coronel Domingos Soares	coronel domingos soares	Paraná	Brasil	-26.2278	-52.0319	5649	
6316954	Cristal	cristal	Río Grande del Sur	Brasil	-30.9997	-52.0483	7299	
6316956	Cristal do Sul	cristal do sul	Río Grande del Sur	Brasil	-27.4539	-53.2464	2692	
6316966	Cruzaltense	cruzaltense	Río Grande del Sur	Brasil	-27.6683	-52.6478	1635	
6316968	Cruzeiro do Iguaçu	cruzeiro do iguacu	Paraná	Brasil	-25.6156	-53.1278	4133	
6316975	Cunhataí	cunhatai	Santa Catarina	Brasil	-26.9694	-53.0933	1968	
6317007	Dezesseis de Novembro	dezesseis de novembro	Río Grande del Sur	Brasil	-28.2253	-55.0458	2507	
6317011	Dilermano de Aguiar	dilermano de aguiar	Río Grande del Sur	Brasil	-29.7064	-54.2083	2806	
6317023	Dois Irmãos das Missões	dois irmaos das missoes	Río Grande del Sur	Brasil	-27.6592	-53.5314	2090	
6317029	Dom Eliseu	dom eliseu	Pará	Brasil	-4.2850	-47.5050	62322	
6317048	Doutor Ricardo	doutor ricardo	Río Grande del Sur	Brasil	-29.0858	-51.9917	1888	
6317055	Eldorado do Sul	eldorado do sul	Río Grande del Sur	Brasil	-30.0839	-51.6161	41902	
6317061	Enéas Marques	eneas marques	Paraná	Brasil	-25.9422	-53.1644	5999	
6317065	Engenho Velho	engenho velho	Río Grande del Sur	Brasil	-27.7081	-52.9128	1296	
6317068	Entre Rios	entre rios	Santa Catarina	Brasil	-26.7236	-52.5606	3402	
6317072	Entre Rios do Sul	entre rios do sul	Río Grande del Sur	Brasil	-27.5281	-52.7325	2685	
6317078	Ermo	ermo	Santa Catarina	Brasil	-28.9825	-49.6436	2269	
6317094	Estação	estacao	Río Grande del Sur	Brasil	-27.9108	-52.2600	5582	
6317104	Estrela Velha	estrela velha	Río Grande del Sur	Brasil	-29.1767	-53.1592	3070	
6317119	Faxinalzinho	faxinalzinho	Río Grande del Sur	Brasil	-27.4242	-52.6731	2520	
6317123	Fazenda Rio Grande	fazenda rio grande	Paraná	Brasil	-25.6575	-49.3081	148873	
6317126	Fazenda Vilanova	fazenda vilanova	Río Grande del Sur	Brasil	-29.5894	-51.8250	4291	
6317143	Flor da Serra do Sul	flor da serra do sul	Paraná	Brasil	-26.2603	-53.3036	4364	
6317144	Flor do Sertão	flor do sertao	Santa Catarina	Brasil	-26.7775	-53.3475	1783	
6317157	Formosa do Sul	formosa do sul	Santa Catarina	Brasil	-26.6469	-52.7942	2682	
6317160	Forquetinha	forquetinha	Río Grande del Sur	Brasil	-29.3806	-52.0944	2393	
6317166	Fraiburgo	fraiburgo	Santa Catarina	Brasil	-27.0261	-50.9214	36584	
6317195	Gentil	gentil	Río Grande del Sur	Brasil	-28.4303	-52.0356	1744	
6317222	Gramado dos Loureiros	gramado dos loureiros	Río Grande del Sur	Brasil	-27.4439	-52.9175	2014	
6317245	Herval dOeste	herval doeste	Santa Catarina	Brasil	-27.1936	-51.4947	21724	
6317249	Honório Serpa	honorio serpa	Paraná	Brasil	-26.1411	-52.3869	4941	
6317277	Imbé	imbe	Río Grande del Sur	Brasil	-29.9753	-50.1281	26824	
6317280	Imbuia	imbuia	Santa Catarina	Brasil	-27.4928	-49.4239	5982	
6317294	Ipixuna do Pará	ipixuna do para	Pará	Brasil	-2.5578	-47.4950	65625	
6317302	Irati	irati	Santa Catarina	Brasil	-26.6564	-52.8922	2069	
6317304	Irineópolis	irineopolis	Santa Catarina	Brasil	-26.2386	-50.7997	10285	
6317311	Itacurubi	itacurubi	Río Grande del Sur	Brasil	-28.7953	-55.2353	2995	
6317319	Itaipulândia	itaipulandia	Paraná	Brasil	-25.1372	-54.3022	11485	
6317344	Jaboatão dos Guararapes	jaboatao dos guararapes	Pernambuco	Brasil	-8.1128	-35.0147	644037	
6317370	Jardim Presidente Dutra	jardim presidente dutra	San Pablo	Brasil	-23.4311	-46.4264	465467	
6317373	Jardinópolis	jardinopolis	Santa Catarina	Brasil	-26.7217	-52.8597	1776	
6317424	Lagoa Bonita do Sul	lagoa bonita do sul	Río Grande del Sur	Brasil	-29.4900	-53.0133	2251	
6317440	Lagoa dos Três Cantos	lagoa dos tres cantos	Río Grande del Sur	Brasil	-28.5708	-52.8578	1738	
6317454	Lajeado do Bugre	lajeado do bugre	Río Grande del Sur	Brasil	-27.6894	-53.1817	2601	
6317464	Lauro de Freitas	lauro de freitas	Bahía	Brasil	-12.8944	-38.3272	203331	
6317468	Leoberto Leal	leoberto leal	Santa Catarina	Brasil	-27.5069	-49.2869	3330	
6317475	Lindoeste	lindoeste	Paraná	Brasil	-25.2600	-53.5761	5175	
6317476	Lindóia do Sul	lindoia do sul	Santa Catarina	Brasil	-27.0533	-52.0667	4549	
6317477	Lindolfo Collor	lindolfo collor	Río Grande del Sur	Brasil	-29.5969	-51.2094	6248	
6317482	Linha Nova	linha nova	Río Grande del Sur	Brasil	-29.4675	-51.2008	1683	
6317511	Mampituba	mampituba	Río Grande del Sur	Brasil	-29.2114	-49.9347	3131	
6317513	Manfrinópolis	manfrinopolis	Paraná	Brasil	-26.1444	-53.3108	2770	
6317542	Mariano Moro	mariano moro	Río Grande del Sur	Brasil	-27.3539	-52.1472	1858	
6317548	Marituba	marituba	Pará	Brasil	-1.3553	-48.3419	119437	
6317564	Mato Castelhano	mato castelhano	Río Grande del Sur	Brasil	-28.2783	-52.1917	2553	
6317569	Mato Queimado	mato queimado	Río Grande del Sur	Brasil	-28.2575	-54.6150	1795	
6317607	Missal	missal	Paraná	Brasil	-25.0919	-54.2475	11064	
6317621	Monte Alegre dos Campos	monte alegre dos campos	Río Grande del Sur	Brasil	-28.6831	-50.7828	3180	
6317624	Monte-Carlo	monte carlo	Santa Catarina	Brasil	-27.2228	-50.9797	9117	
6317645	Morrinhos do Sul	morrinhos do sul	Río Grande del Sur	Brasil	-29.3650	-49.9347	3071	
6317655	Morro Grande	morro grande	Santa Catarina	Brasil	-28.8006	-49.7208	3010	
6317656	Morro Redondo	morro redondo	Río Grande del Sur	Brasil	-31.5883	-52.6319	6046	
6317680	Nicolau Vergueiro	nicolau vergueiro	Río Grande del Sur	Brasil	-28.5358	-52.4642	1932	
6317714	Nova Boa Vista	nova boa vista	Río Grande del Sur	Brasil	-27.9942	-52.9789	2042	
6317730	Nova Erechim	nova erechim	Santa Catarina	Brasil	-26.9025	-52.9058	5155	
6317735	Nova Esperança do Sudoeste	nova esperanca do sudoeste	Paraná	Brasil	-25.9072	-53.2625	5597	
6317745	Nova Itaberaba	nova itaberaba	Santa Catarina	Brasil	-26.9397	-52.8122	4536	
6317760	Nova Prata do Iguaçu	nova prata do iguacu	Paraná	Brasil	-25.6325	-53.3467	12699	
6317781	Novo Gama	novo gama	Goiás	Brasil	-16.0592	-48.0394	107663	
6317783	Novo Horizonte	novo horizonte	Santa Catarina	Brasil	-26.4444	-52.8336	2643	
6317793	Novo Machado	novo machado	Río Grande del Sur	Brasil	-27.5736	-54.5053	3198	
6317801	Novo Repartimento	novo repartimento	Pará	Brasil	-4.3306	-49.7964	60438	
6317805	Novo Tiradentes	novo tiradentes	Río Grande del Sur	Brasil	-27.5625	-53.1819	2146	
6317837	Paço do Lumiar	paco do lumiar	Maranhão	Brasil	-2.5322	-44.1075	155307	
6317845	Paial	paial	Santa Catarina	Brasil	-27.2522	-52.4981	1927	
6317854	Palma Sola	palma sola	Santa Catarina	Brasil	-26.3475	-53.2783	7605	
6317872	Parauapebas	parauapebas	Pará	Brasil	-6.0675	-49.9022	305771	
6317877	Passa Sete	passa sete	Río Grande del Sur	Brasil	-29.4533	-52.9614	3983	
6317885	Passo de Torres	passo de torres	Santa Catarina	Brasil	-29.3211	-49.7243	12897	
6317929	Peritiba	peritiba	Santa Catarina	Brasil	-27.3731	-51.9039	2992	
6317936	Petrolândia	petrolandia	Santa Catarina	Brasil	-27.5353	-49.6981	6716	
6317953	Pinhais	pinhais	Paraná	Brasil	-25.4447	-49.1925	117000	
6317956	Pinhal	pinhal	Río Grande del Sur	Brasil	-27.5108	-53.2150	2959	
6317958	Pinhal de São Bento	pinhal de sao bento	Paraná	Brasil	-26.0303	-53.4831	2761	
6317964	Pinheirinho do Vale	pinheirinho do vale	Río Grande del Sur	Brasil	-27.2097	-53.6119	4540	
6317990	Planalto	planalto	Paraná	Brasil	-25.7161	-53.7661	14374	
6317992	Planalto Alegre	planalto alegre	Santa Catarina	Brasil	-27.0703	-52.8656	2946	
6318014	Ponte Preta	ponte preta	Río Grande del Sur	Brasil	-27.6539	-52.4881	1575	
6318029	Porto Barreiro	porto barreiro	Paraná	Brasil	-25.5472	-52.4083	3110	
6318036	Porto Vera Cruz	porto vera cruz	Río Grande del Sur	Brasil	-27.7361	-54.9006	1560	
6318053	Presidente Castelo Branco	presidente castelo branco	Santa Catarina	Brasil	-27.2231	-51.8072	1689	
6318065	Presidente Lucena	presidente lucena	Río Grande del Sur	Brasil	-29.5194	-51.1781	3077	
6318067	Presidente Nereu	presidente nereu	Santa Catarina	Brasil	-27.2772	-49.3903	2301	
6318075	Princesa	princesa	Santa Catarina	Brasil	-26.4419	-53.5983	2964	
6318102	Ramilândia	ramilandia	Paraná	Brasil	-25.1203	-54.0253	4221	
6318107	Redenção	redencao	Pará	Brasil	-8.0286	-50.0314	85563	
6318172	Riqueza	riqueza	Santa Catarina	Brasil	-27.0669	-53.3217	4768	
6318182	Rolim de Moura	rolim de moura	Rondonia	Brasil	-11.8036	-61.8033	56406	
6318184	Rondon do Pará	rondon do para	Pará	Brasil	-4.7761	-48.0672	52803	
6318194	Rurópolis	ruropolis	Pará	Brasil	-4.0956	-54.9103	51500	
6318197	Sagrada Família	sagrada familia	Río Grande del Sur	Brasil	-27.7069	-53.1356	2480	
6318204	Saltinho	saltinho	Santa Catarina	Brasil	-26.6092	-53.0561	3632	
6318207	Salto do Jacuí	salto do jacui	Río Grande del Sur	Brasil	-29.0883	-53.2125	10203	
6318208	Salto do Lontra	salto do lontra	Paraná	Brasil	-25.7839	-53.3086	15223	
6318210	Salvador das Missões	salvador das missoes	Río Grande del Sur	Brasil	-28.1264	-54.8353	2877	
6318246	Santa Helena	santa helena	Santa Catarina	Brasil	-26.9375	-53.6192	2425	
6318252	Santa Izabel do Oeste	santa izabel do oeste	Paraná	Brasil	-25.8211	-53.4844	14070	
6318257	Santa Lúcia	santa lucia	Paraná	Brasil	-25.4069	-53.5658	3644	
6318263	Santa Luzia	santa luzia	Maranhão	Brasil	-3.9633	-45.6583	57635	
6318299	Santa Rosa de Lima	santa rosa de lima	Santa Catarina	Brasil	-28.0392	-49.1278	2088	
6318302	Santa Rosa do Sul	santa rosa do sul	Santa Catarina	Brasil	-29.1361	-49.7000	9792	
6318312	Santa Terezinha	santa terezinha	Santa Catarina	Brasil	-26.7786	-50.0081	8066	
6318317	Santa Terezinha de Itaipu	santa terezinha de itaipu	Paraná	Brasil	-25.4400	-54.4016	24262	
6318319	Santa Terezinha do Progresso	santa terezinha do progresso	Santa Catarina	Brasil	-26.6189	-53.2017	2576	
6318335	Santiago do Sul	santiago do sul	Santa Catarina	Brasil	-26.6394	-52.6847	1651	
6318357	Santo Antônio do Descoberto	santo antonio do descoberto	Goiás	Brasil	-15.9397	-48.2550	75829	
6318358	Santo Antônio do Palma	santo antonio do palma	Río Grande del Sur	Brasil	-28.4969	-52.0247	2091	
6318359	Santo Antônio do Planalto	santo antonio do planalto	Río Grande del Sur	Brasil	-28.3961	-52.6911	2089	
6318375	Santo Expedito do Sul	santo expedito do sul	Río Grande del Sur	Brasil	-27.9083	-51.6447	2349	
6318387	São Bernardino	sao bernardino	Santa Catarina	Brasil	-26.4700	-52.9644	2684	
6318400	São Cristovão do Sul	sao cristovao do sul	Santa Catarina	Brasil	-27.2667	-50.4406	6084	
6318464	São João do Polêsine	sao joao do polesine	Río Grande del Sur	Brasil	-29.6139	-53.4456	2649	
6318530	São Ludgero	sao ludgero	Santa Catarina	Brasil	-28.3258	-49.1767	13509	
6318551	São Miguel da Boa Vista	sao miguel da boa vista	Santa Catarina	Brasil	-26.6903	-53.2514	1781	
6318560	São Paulo das Missões	sao paulo das missoes	Río Grande del Sur	Brasil	-28.0214	-54.9361	5846	
6318564	São Pedro das Missões	sao pedro das missoes	Río Grande del Sur	Brasil	-27.7717	-53.2550	1757	
6318569	São Pedro da Serra	sao pedro da serra	Río Grande del Sur	Brasil	-29.4211	-51.5133	3548	
6318572	São Pedro do Butiá	sao pedro do butia	Río Grande del Sur	Brasil	-28.1244	-54.8872	3070	
6318575	São Pedro do Iguaçu	sao pedro do iguacu	Paraná	Brasil	-24.9356	-53.8553	5784	
6318627	São Valério do Sul	sao valerio do sul	Río Grande del Sur	Brasil	-27.7872	-53.9369	2543	
6318637	Saudade do Iguaçu	saudade do iguacu	Paraná	Brasil	-25.6944	-52.6189	6108	
6318648	Segredo	segredo	Río Grande del Sur	Brasil	-29.3414	-52.9792	6009	
6318666	Serra Alta	serra alta	Santa Catarina	Brasil	-26.7292	-53.0422	3303	
6318678	Serranópolis do Iguaçu	serranopolis do iguacu	Paraná	Brasil	-25.3800	-54.0517	5007	
6318694	Simões Filho	simoes filho	Bahía	Brasil	-12.7844	-38.4039	114559	
6318696	Sinop	sinop	Mato Grosso	Brasil	-11.8642	-55.5025	223780	
6318714	Sorriso	sorriso	Mato Grosso	Brasil	-12.5453	-55.7114	124665	
6318723	Sul Brasil	sul brasil	Santa Catarina	Brasil	-26.7361	-52.9647	2832	
6318732	Tailândia	tailandia	Pará	Brasil	-2.9472	-48.9531	72493	
6318738	Tangará da Serra	tangara da serra	Mato Grosso	Brasil	-14.6194	-57.4858	114603	
6318755	Teixeira de Freitas	teixeira de freitas	Bahía	Brasil	-17.5350	-39.7419	145216	
6318771	Tigrinhos	tigrinhos	Santa Catarina	Brasil	-26.6878	-53.1581	2329	
6318776	Timbó Grande	timbo grande	Santa Catarina	Brasil	-26.6150	-50.6742	7342	
6318777	Tio Hugo	tio hugo	Río Grande del Sur	Brasil	-28.5797	-52.5992	3267	
6318788	Travesseiro	travesseiro	Río Grande del Sur	Brasil	-29.2942	-52.0553	2152	
6318792	Três Forquilhas	tres forquilhas	Río Grande del Sur	Brasil	-29.5369	-50.0644	2760	
6318794	Três Palmeiras	tres palmeiras	Río Grande del Sur	Brasil	-27.6147	-52.8436	4716	
6318811	Tunápolis	tunapolis	Santa Catarina	Brasil	-26.9689	-53.6392	4916	
6318813	Tupanci do Sul	tupanci do sul	Río Grande del Sur	Brasil	-27.9253	-51.5364	1374	
6318818	Turuçu	turucu	Río Grande del Sur	Brasil	-31.4217	-52.1783	3419	
6318829	União da Serra	uniao da serra	Río Grande del Sur	Brasil	-28.7953	-52.0369	1170	
6318831	União do Oeste	uniao do oeste	Santa Catarina	Brasil	-26.7611	-52.8553	2774	
6318852	Vale Real	vale real	Río Grande del Sur	Brasil	-29.3983	-51.2536	6058	
6318856	Valparaíso de Goiás	valparaiso de goias	Goiás	Brasil	-16.0658	-47.9786	218416	
6318857	Vanini	vanini	Río Grande del Sur	Brasil	-28.4783	-51.8450	2004	
6318859	Vargeão	vargeao	Santa Catarina	Brasil	-26.8636	-52.1550	3634	
6318860	Vargem	vargem	Santa Catarina	Brasil	-27.4892	-50.9750	2627	
6318861	Vargem Bonita	vargem bonita	Santa Catarina	Brasil	-27.0067	-51.7400	4576	
6318864	Vargem Grande Paulista	vargem grande paulista	San Pablo	Brasil	-23.6033	-47.0264	50415	
6318880	Vera Cruz do Oeste	vera cruz do oeste	Paraná	Brasil	-25.0578	-53.8769	8215	
6318907	Vila Lângaro	vila langaro	Río Grande del Sur	Brasil	-28.1072	-52.1442	2079	
6318918	Vila Nova do Sul	vila nova do sul	Río Grande del Sur	Brasil	-30.3439	-53.8828	3863	
6318943	Vista Alegre	vista alegre	Río Grande del Sur	Brasil	-27.3669	-53.4903	2660	
6318951	Vitória das Missões	vitoria das missoes	Río Grande del Sur	Brasil	-28.3511	-54.4964	3260	
6318964	Xangri-lá	xangri la	Río Grande del Sur	Brasil	-29.8008	-50.0436	16463	
6318967	Novo Xingu	novo xingu	Río Grande del Sur	Brasil	-27.7467	-53.0572	1646	
6318972	Zortéa	zortea	Santa Catarina	Brasil	-27.4514	-51.5553	3930	
6318976	Salvador do Sul	salvador do sul	Río Grande del Sur	Brasil	-29.4383	-51.5114	6879	
6318988	Ipiranga do Sul	ipiranga do sul	Río Grande del Sur	Brasil	-27.9367	-52.4264	1720	
6691980	Punta del Diablo	punta del diablo	Rocha	Uruguay	-34.0458	-53.5405	300	
6693576	San Pedro de la Paz	san pedro de la paz	Biobío	Chile	-36.8390	-73.1003	121631	
6942538	Costa del Este	costa del este	Buenos Aires	Argentina	-36.6112	-56.6933	6916	
6942842	Bella Italia	bella italia	Santa Fe	Argentina	-31.2818	-61.4109	1100	
7116865	Cariló	carilo	Buenos Aires	Argentina	-37.1652	-56.8913	1553	
7116866	Villa Mercedes	villa mercedes	San Luis	Argentina	-33.6757	-65.4578	96781	
7281017	La Pintana	la pintana	Región Metropolitana	Chile	-33.5833	-70.6342	201178	
7281020	Lo Prado	lo prado	Región Metropolitana	Chile	-33.4443	-70.7255	104316	
7290718	Barra da Tijuca	barra da tijuca	Río de Janeiro	Brasil	-22.9983	-43.3655	421438	
7304381	Villa Berna	villa berna	Córdoba	Argentina	-31.9142	-64.7325	5000	
7304382	Mar de las Pampas	mar de las pampas	Buenos Aires	Argentina	-37.3251	-57.0218	1000	
7304383	Cuesta Blanca	cuesta blanca	Córdoba	Argentina	-31.4866	-64.5715	3200	
7535637	Avellaneda	avellaneda	Buenos Aires	Argentina	-34.6602	-58.3674	367554	
7576513	Las Vegas	las vegas	Canelones	Uruguay	-34.6626	-55.8298	0	
7602115	La Aguada	la aguada	Rocha	Uruguay	-34.6374	-54.1604	0	
7602710	Ciudad de la Costa	ciudad de la costa	Canelones	Uruguay	-34.8197	-55.9520	0	
7645166	San Miguel	san miguel	Buenos Aires	Argentina	-34.5433	-58.7123	168762	
7645440	Costa Azul	costa azul	Rocha	Uruguay	-34.6292	-54.1531	1090	
7646431	Andresito	andresito	Misiones	Argentina	-25.6700	-54.0455	14097	comandante andresito
7646991	Palmar	palmar	Soriano	Uruguay	-33.0625	-57.4607	456	
7647007	San Carlos de Bariloche	san carlos de bariloche	Río Negro	Argentina	-41.1456	-71.3082	95394	bariloche
7693259	Dona Emma	dona emma	Santa Catarina	Brasil	-26.9866	-49.7226	4221	dona ema
7729799	Playa Hermosa	playa hermosa	Maldonado	Uruguay	-34.8373	-55.3005	0	
7731686	Cerro Ejido	cerro ejido	Artigas	Uruguay	-30.4269	-56.4656	0	
7768519	Vitor Meireles	vitor meireles	Santa Catarina	Brasil	-26.8822	-49.8349	5370	victor meireles
7778796	Moreno	moreno	Buenos Aires	Argentina	-34.6340	-58.7914	148290	
7838845	Solymar	solymar	Canelones	Uruguay	-34.8291	-55.9637	0	
7838846	El Bosque	el bosque	Canelones	Uruguay	-34.8378	-55.9731	0	
7838847	Lagomar	lagomar	Canelones	Uruguay	-34.8377	-55.9832	0	
7838848	Shangrila	shangrila	Canelones	Uruguay	-34.8464	-55.9981	0	
7838849	City Park	city park	Canelones	Uruguay	-34.8581	-56.0092	0	parque carrasco,parque de carrasco
7914030	Malvin	malvin	Montevideo	Uruguay	-34.8912	-56.0994	0	
7914084	Punta Gorda	punta gorda	Montevideo	Uruguay	-34.8927	-56.0817	0	
7914242	Estación Atlántida	estacion atlantida	Canelones	Uruguay	-34.7448	-55.7642	0	
7914622	Parque del Plata	parque del plata	Canelones	Uruguay	-34.7587	-55.7208	0	
7914699	Villa Argentina	villa argentina	Canelones	Uruguay	-34.7682	-55.7757	0	
8015350	Santa Catalina - Dique Lujan	santa catalina dique lujan	Buenos Aires	Argentina	-34.3837	-58.7067	1600	
8057939	Portones de Hierro y Campodónico	portones de hierro y campodonico	Artigas	Uruguay	-30.2730	-57.5639	0	campodonico
8057940	Coronado	coronado	Artigas	Uruguay	-30.2979	-57.6112	0	
8057961	Ingeniero Agrónomo Alfredo Mones Quintela	ingeniero agronomo alfredo mones quintela	Artigas	Uruguay	-30.3738	-57.6638	531	calpica itacumbu
8057962	Cainsa	cainsa	Artigas	Uruguay	-30.3870	-57.6151	0	cainsa itacumbu
8058695	Sarandí de Yacuy	sarandi de yacuy	Artigas	Uruguay	-30.7410	-57.6296	0	
8058697	Local Feria Don Félix	local feria don felix	Artigas	Uruguay	-30.6881	-57.6925	0	
8058705	La Garrapata	la garrapata	Artigas	Uruguay	-30.6028	-57.3478	0	
8058715	Local Feria Itacumbú	local feria itacumbu	Artigas	Uruguay	-30.4848	-57.4153	0	
8058737	Paredón	paredon	Artigas	Uruguay	-30.6648	-57.7889	0	
8058796	La Azotea	la azotea	Artigas	Uruguay	-30.5137	-57.6675	0	
8058822	Colonia Viñar	colonia vinar	Artigas	Uruguay	-30.4675	-57.6156	0	
8309066	Yacare	yacare	Artigas	Uruguay	-30.5927	-57.4154	0	
8358381	Cuareim	cuareim	Artigas	Uruguay	-30.2252	-57.5680	1025	
8469056	Lomas	lomas	Rocha	Uruguay	-34.5903	-54.1734	0	
8521750	Buenos Aires	buenos aires	Maldonado	Uruguay	-34.9400	-54.9430	0	
8521752	Tres Cruces	tres cruces	Montevideo	Uruguay	-34.8962	-56.1680	0	tres cuces
8534633	Taquara	taquara	Río de Janeiro	Brasil	-22.9258	-43.3798	107188	
8538180	Colonia Palma	colonia palma	Artigas	Uruguay	-30.5842	-57.6780	0	
8555964	Sauce de Portezuelo	sauce de portezuelo	Maldonado	Uruguay	-34.8729	-55.1396	0	portezuelo
8555965	Punta Ballena	punta ballena	Maldonado	Uruguay	-34.8883	-55.0391	0	
8555966	Chihuahua	chihuahua	Maldonado	Uruguay	-34.8741	-55.0888	0	
9072742	Jardines de Pando	jardines de pando	Canelones	Uruguay	-34.6861	-55.9656	0	
9072748	Malvín Norte	malvin norte	Montevideo	Uruguay	-34.8810	-56.1168	0	
9072749	Las Canteras	las canteras	Montevideo	Uruguay	-34.8714	-56.1058	0	
9848171	Butia Inferior	butia inferior	Río Grande del Sur	Brasil	-28.0711	-54.8853	0	
9883523	Castillos	castillos	Rocha	Uruguay	-34.1617	-53.8220	0	
9883528	Barrio La Falda	barrio la falda	Maldonado	Uruguay	-34.8529	-55.2696	0	
9883529	Barrio Los Angeles	barrio los angeles	Maldonado	Uruguay	-34.8533	-55.2870	0	
9883531	Playa Grande	playa grande	Maldonado	Uruguay	-34.8498	-55.3020	0	
9883533	Punta Colorada	punta colorada	Maldonado	Uruguay	-34.9006	-55.2596	0	
9883535	San Francisco	san francisco	Maldonado	Uruguay	-34.8854	-55.2694	0	
10097999	Aguada	aguada	Montevideo	Uruguay	-34.8914	-56.1889	0	
10098009	Aires Puros	aires puros	Montevideo	Uruguay	-34.8515	-56.1885	0	
10098015	Atahualpa	atahualpa	Montevideo	Uruguay	-34.8647	-56.1897	0	
10098021	Barrio Sur	barrio sur	Montevideo	Uruguay	-34.9122	-56.1888	0	
10098029	Bolívar	bolivar	Montevideo	Uruguay	-34.8690	-56.1573	0	
10098033	Brazo Oriental	brazo oriental	Montevideo	Uruguay	-34.8641	-56.1761	0	
10098077	Carrasco Norte	carrasco norte	Montevideo	Uruguay	-34.8747	-56.0669	0	
10098107	Jacinto Vera	jacinto vera	Montevideo	Uruguay	-34.8745	-56.1698	0	
10098114	La Blanqueada	la blanqueada	Montevideo	Uruguay	-34.8874	-56.1536	0	
10098117	La Comercial	la comercial	Montevideo	Uruguay	-34.8872	-56.1680	0	
10098122	La Teja	la teja	Montevideo	Uruguay	-34.8648	-56.2340	0	
10098127	Lezica	lezica	Montevideo	Uruguay	-34.7906	-56.2548	0	
10098131	Melilla	melilla	Montevideo	Uruguay	-34.7577	-56.2907	0	
10098139	Palermo	palermo	Montevideo	Uruguay	-34.9102	-56.1784	0	
10098141	Parque Batlle	parque batlle	Montevideo	Uruguay	-34.8943	-56.1455	0	
10098238	Parque Rodó	parque rodo	Montevideo	Uruguay	-34.9114	-56.1668	0	
10098244	Paso de la Arena	paso de la arena	Montevideo	Uruguay	-34.8210	-56.3123	0	
10098249	Pocitos Nuevo	pocitos nuevo	Montevideo	Uruguay	-34.9074	-56.1399	0	
10098254	Prado	prado	Montevideo	Uruguay	-34.8640	-56.2028	0	
10098279	Barros Blancos	barros blancos	Canelones	Uruguay	-34.7524	-56.0026	31650	
10098311	La Casilla	la casilla	Flores	Uruguay	-33.6703	-56.9472	0	
10098317	Cerro Colorado	cerro colorado	Flores	Uruguay	-33.7262	-56.7989	0	
10098370	Arenas de José Ignacio	arenas de jose ignacio	Maldonado	Uruguay	-34.8223	-54.6224	0	
10098384	Abra de Perdomo	abra de perdomo	Maldonado	Uruguay	-34.7396	-54.9864	0	
10098391	Barrio Hipódromo	barrio hipodromo	Maldonado	Uruguay	-34.8615	-54.9431	0	
10098397	Canteras de Marelli	canteras de marelli	Maldonado	Uruguay	-34.8435	-54.9451	0	
10098401	Cerro Pelado	cerro pelado	Maldonado	Uruguay	-34.8815	-54.9767	0	
10098411	La Capuera	la capuera	Maldonado	Uruguay	-34.8541	-55.1290	0	
10098414	Ocean Park	ocean park	Maldonado	Uruguay	-34.8690	-55.1151	0	
10098415	Playa Verde	playa verde	Maldonado	Uruguay	-34.8266	-55.3146	0	
10098419	Punta Negra	punta negra	Maldonado	Uruguay	-34.8893	-55.2169	0	
10098425	Balneario Buenos Aires	balneario buenos aires	Maldonado	Uruguay	-34.8884	-54.7931	0	
10098438	Edén Rock	eden rock	Maldonado	Uruguay	-34.8650	-54.7558	0	
10098447	El Chorro	el chorro	Maldonado	Uruguay	-34.9021	-54.8128	0	
10098449	El Edén	el eden	Maldonado	Uruguay	-34.6308	-55.0563	0	
10098454	El Tesoro	el tesoro	Maldonado	Uruguay	-34.9033	-54.8702	0	
10098500	Santa Mónica	santa monica	Maldonado	Uruguay	-34.8497	-54.6993	0	
10098508	Sarandí del Mataojo	sarandi del mataojo	Maldonado	Uruguay	-34.6728	-55.0382	0	
10098514	Zanja del Tigre	zanja del tigre	Maldonado	Uruguay	-34.5790	-55.0594	0	
10098531	Cerros Azules	cerros azules	Maldonado	Uruguay	-34.7660	-55.3650	0	
10098534	La Sierra	la sierra	Canelones	Uruguay	-34.7473	-55.4001	0	
10098545	Solís Grande	solis grande	Canelones	Uruguay	-34.7130	-55.4390	0	
10098567	La Esmeralda	la esmeralda	Rocha	Uruguay	-34.1573	-53.6976	0	
10098576	Arachania	arachania	Rocha	Uruguay	-34.6148	-54.1507	0	
10098585	Diamante de La Pedrera	diamante de la pedrera	Rocha	Uruguay	-34.6026	-54.1411	0	
10098586	Punta Rubia	punta rubia	Rocha	Uruguay	-34.5777	-54.1201	0	
10098590	Santa Isabel	santa isabel	Rocha	Uruguay	-34.7143	-54.3690	0	
10098597	San Antonio	san antonio	Rocha	Uruguay	-34.5479	-54.0786	0	
10098634	Ciudad del Plata	ciudad del plata	San José	Uruguay	-34.7670	-56.3838	0	
10121511	Santa Catalina	santa catalina	Montevideo	Uruguay	-34.8894	-56.2937	0	
10121513	Casaba	casaba	Montevideo	Uruguay	-34.8848	-56.2745	0	
10121515	Cerro Norte	cerro norte	Montevideo	Uruguay	-34.8714	-56.2599	0	
10172104	Adrogué	adrogue	Buenos Aires	Argentina	-34.8004	-58.3838	28265	
10174965	Paso Bonilla	paso bonilla	Tacuarembó	Uruguay	-31.8076	-55.9793	510	
10174966	Barrio La Humedad	barrio la humedad	Tacuarembó	Uruguay	-32.1714	-55.0155	0	
10174967	Cruz de los Caminos	cruz de los caminos	Tacuarembó	Uruguay	-32.2326	-54.9671	0	
10174968	Balneario Ipora	balneario ipora	Tacuarembó	Uruguay	-31.6665	-55.9640	0	
10174969	Barrio Los Molles	barrio los molles	Tacuarembó	Uruguay	-31.6867	-55.9493	0	
10341404	San Luis	san luis	Colonia	Uruguay	-34.2408	-57.5501	0	
10342017	Joaquin Swarez	joaquin swarez	Colonia	Uruguay	-34.2731	-57.6123	0	
10634558	El Canelón	el canelon	Rocha	Uruguay	-34.5957	-54.4158	0	
10634561	La Ribiera	la ribiera	Rocha	Uruguay	-34.5452	-54.3266	30	
10634562	Puerto de los Botes	puerto de los botes	Rocha	Uruguay	-34.5448	-54.3185	0	
10634569	Santa Isabel	santa isabel	Rocha	Uruguay	-34.5572	-54.1001	0	
10634579	Cuchilla de Gazón	cuchilla de gazon	Rocha	Uruguay	-34.6708	-54.4230	0	
10634580	Picada Tolosa	picada tolosa	Rocha	Uruguay	-34.6434	-54.5025	0	
10634590	Barrio Torres	barrio torres	Rocha	Uruguay	-34.2108	-53.8447	0	
10634642	Las Chacras	las chacras	Rocha	Uruguay	-34.4583	-54.2965	0	
10634645	El Caracol	el caracol	Rocha	Uruguay	-34.7877	-54.5384	0	
10636316	Capacho	capacho	Rocha	Uruguay	-33.8947	-53.5286	0	
10636331	Barrio Pereira	barrio pereira	Rocha	Uruguay	-33.8845	-53.5209	0	
10636332	Las Cholgas	las cholgas	Rocha	Uruguay	-33.9077	-53.5141	0	
10636405	El Chimango	el chimango	Rocha	Uruguay	-33.8256	-54.1952	0	
10636492	Los Tacuruses	los tacuruses	Rocha	Uruguay	-33.3626	-53.8550	0	
10636508	Puimayen	puimayen	Lavalleja	Uruguay	-33.7741	-53.4093	1346	
10636535	Palmares de la Coronilla	palmares de la coronilla	Rocha	Uruguay	-33.8491	-53.4840	0	
10636630	Las Achiras	las achiras	Lavalleja	Uruguay	-33.7259	-54.6237	0	
10636632	Rincón de Cebollatí	rincon de cebollati	Lavalleja	Uruguay	-33.6533	-54.4554	0	
10636635	Molles de Cañada Grande	molles de canada grande	Lavalleja	Uruguay	-33.6221	-54.5427	0	
10636660	Poblado Pedro Aramendía	poblado pedro aramendia	Lavalleja	Uruguay	-33.6378	-54.6195	0	
10637093	El Bellaco	el bellaco	Treinta y Tres	Uruguay	-33.4372	-54.5511	0	
10637102	Alonso	alonso	Lavalleja	Uruguay	-33.4199	-54.3880	0	
10637766	Lechiguana de Corrales de Cebollatí	lechiguana de corrales de cebollati	Treinta y Tres	Uruguay	-33.3426	-54.2597	0	
10639204	Tres Bocas	tres bocas	Treinta y Tres	Uruguay	-33.1395	-53.7182	0	
10641276	Los Ceibos	los ceibos	Treinta y Tres	Uruguay	-33.1821	-54.2256	0	
10641287	Verde Alto	verde alto	Treinta y Tres	Uruguay	-33.1584	-54.4393	0	
10641288	Bañado de los Olivera	banado de los olivera	Treinta y Tres	Uruguay	-33.2024	-54.4402	0	
10641674	Rincón de los Francos	rincon de los francos	Treinta y Tres	Uruguay	-33.1727	-54.6224	0	
10641708	Las Cumbres	las cumbres	Maldonado	Uruguay	-34.8468	-55.0317	0	
10641879	Abra de Castellanos	abra de castellanos	Maldonado	Uruguay	-34.6297	-55.3748	0	
10641917	Partido Oeste	partido oeste	Maldonado	Uruguay	-34.7188	-54.9610	0	
10641918	Guardia Vieja	guardia vieja	Maldonado	Uruguay	-34.7363	-55.0236	0	
10641919	Los Ceibos	los ceibos	Maldonado	Uruguay	-34.7644	-54.9671	0	
10641927	Villa Delia	villa delia	Maldonado	Uruguay	-34.8888	-54.9883	0	
10641928	Pinares	pinares	Maldonado	Uruguay	-34.9084	-54.9863	0	
10642013	El Placer	el placer	Maldonado	Uruguay	-34.9195	-54.8803	0	
10642052	Parque Medina	parque medina	Maldonado	Uruguay	-34.7983	-54.8927	0	
10642265	Estación José Ignacio	estacion jose ignacio	Maldonado	Uruguay	-34.6889	-54.7118	0	
10642314	Puntas de José Ignacio	puntas de jose ignacio	Maldonado	Uruguay	-34.4209	-54.5866	0	
10642370	Solís Grande	solis grande	Lavalleja	Uruguay	-34.4782	-55.5309	0	
10642391	La Plata	la plata	Lavalleja	Uruguay	-34.4324	-55.3020	0	
10642403	Velázquez	velazquez	Lavalleja	Uruguay	-34.4707	-55.2859	0	
10642737	Higueritas	higueritas	Lavalleja	Uruguay	-34.3442	-55.2820	0	
10642756	Barrio La Coronilla-Ancap	barrio la coronilla ancap	Lavalleja	Uruguay	-34.3946	-55.2990	0	
10642764	Campanero	campanero	Lavalleja	Uruguay	-34.3307	-55.2499	0	
10642770	Marco de Los Reyes	marco de los reyes	Lavalleja	Uruguay	-34.3918	-54.9852	0	
10642831	Sauce de Aiguá	sauce de aigua	Maldonado	Uruguay	-34.2617	-54.7264	0	
10642886	Paso de Los Talas	paso de los talas	Maldonado	Uruguay	-34.1087	-54.5220	0	
10642889	Estación Ortíz	estacion ortiz	Lavalleja	Uruguay	-34.3398	-55.3933	0	
10642890	Estación Solís	estacion solis	Lavalleja	Uruguay	-34.3663	-55.4478	0	
10642894	Villa del Rosario	villa del rosario	Lavalleja	Uruguay	-34.3144	-55.4771	0	
10643034	Puntas de Santa Lucía	puntas de santa lucia	Lavalleja	Uruguay	-34.1919	-55.1609	0	
10643057	Costas del Soldado	costas del soldado	Lavalleja	Uruguay	-34.1906	-55.3451	0	
10643058	El Soldado	el soldado	Lavalleja	Uruguay	-34.2057	-55.3622	0	
10643213	Gaetán	gaetan	Lavalleja	Uruguay	-34.1290	-55.4811	0	
10645471	Rincón de Mariscala	rincon de mariscala	Lavalleja	Uruguay	-33.9347	-54.5856	0	
10861463	Sierra del Mar	sierra del mar	Canelones	Uruguay	-34.7917	-55.4701	0	
10861464	Guazu-Virá	guazu vira	Canelones	Uruguay	-34.7655	-55.6126	0	
10861465	Bello Horizonte	bello horizonte	Canelones	Uruguay	-34.7710	-55.6407	0	
10861466	Fortín de Santa Rosa	fortin de santa rosa	Canelones	Uruguay	-34.7708	-55.8081	0	
10861467	Marindia	marindia	Canelones	Uruguay	-34.7743	-55.8241	3543	
10861468	Estación La Floresta	estacion la floresta	Canelones	Uruguay	-34.7347	-55.6856	0	
10861469	Neptunia	neptunia	Canelones	Uruguay	-34.7884	-55.8800	0	
10861470	Pinamar	pinamar	Canelones	Uruguay	-34.7869	-55.8588	0	
10861472	El Pinar	el pinar	Canelones	Uruguay	-34.7948	-55.8895	0	
10861473	Colinas de Solymar	colinas de solymar	Canelones	Uruguay	-34.8033	-55.9595	0	
10861474	La Montañesa	la montanesa	Canelones	Uruguay	-34.7200	-55.8797	0	
10861475	La Palmita	la palmita	Canelones	Uruguay	-34.6895	-55.8023	0	
10861485	Capilla de Cella	capilla de cella	Canelones	Uruguay	-34.6989	-55.5189	0	
10861486	Estanque de Pando	estanque de pando	Canelones	Uruguay	-34.6944	-55.9706	0	
10861487	Villa Jardín	villa jardin	Canelones	Uruguay	-34.6861	-55.9656	0	
10861488	Villa San Cono	villa san cono	Canelones	Uruguay	-34.7028	-55.8876	0	
10861489	Estación Pedrera	estacion pedrera	Canelones	Uruguay	-34.6103	-55.8153	0	
10861495	Villa Aeroparque	villa aeroparque	Canelones	Uruguay	-34.7913	-55.9957	0	
10861498	Villa San José	villa san jose	Canelones	Uruguay	-34.7170	-56.0737	0	
10861506	Rincón del Colorado	rincon del colorado	Canelones	Uruguay	-34.6889	-56.3329	0	
10861507	Parada Cabrera	parada cabrera	Canelones	Uruguay	-34.6238	-56.2545	0	
10861508	Villa Felicidad	villa felicidad	Canelones	Uruguay	-34.6422	-56.2407	0	
10861569	Puntas de Pantanoso	puntas de pantanoso	Canelones	Uruguay	-34.5429	-56.0601	0	
10861690	Paso de las Toscas	paso de las toscas	Canelones	Uruguay	-34.6717	-56.3541	0	
10861691	Cerrillos al Sur	cerrillos al sur	Canelones	Uruguay	-34.6369	-56.3561	0	
10861692	Paso del Bote	paso del bote	Canelones	Uruguay	-34.6210	-56.4516	0	
10861697	Parador Tajes	parador tajes	Canelones	Uruguay	-34.6085	-56.4673	0	
10861701	Paso Palomeque	paso palomeque	Canelones	Uruguay	-34.5159	-56.2578	0	
10861705	Costa de Pando	costa de pando	Canelones	Uruguay	-34.5669	-55.9793	0	
10861730	Paso Espinosa	paso espinosa	Canelones	Uruguay	-34.4943	-56.2792	0	
10861733	La Paloma	la paloma	Canelones	Uruguay	-34.4883	-56.1521	0	
10861755	Castellanos	castellanos	Canelones	Uruguay	-34.3777	-55.9573	0	
10861868	Paso de los Novillos	paso de los novillos	Florida	Uruguay	-34.1660	-56.4012	0	
10861910	Berrondo	berrondo	Florida	Uruguay	-34.1474	-56.2775	0	
10861916	Juncal	juncal	Florida	Uruguay	-34.0971	-56.1851	0	
10861942	Talita	talita	Florida	Uruguay	-33.9252	-56.0422	0	
10862537	Estancia Bichadero	estancia bichadero	Río Negro	Uruguay	-32.9693	-57.7129	0	
10862540	Paso de los Cobres	paso de los cobres	Río Negro	Uruguay	-32.9451	-57.5530	0	
10862561	La Unión	la union	Río Negro	Uruguay	-32.8431	-57.9103	0	
10862571	El Ombú	el ombu	Río Negro	Uruguay	-32.8578	-57.4556	0	
10862616	El Totoral	el totoral	Flores	Uruguay	-33.4318	-56.9709	0	
10862625	Feliciano	feliciano	Durazno	Uruguay	-33.1860	-56.8083	0	
10862647	El Progreso	el progreso	Río Negro	Uruguay	-32.7325	-56.9485	0	
10862666	La Coronilla	la coronilla	Río Negro	Uruguay	-32.6098	-56.7532	0	
10862710	Tres Quintas	tres quintas	Río Negro	Uruguay	-32.7003	-57.9964	0	
10862722	Mataojo	mataojo	Río Negro	Uruguay	-32.6472	-57.2565	0	
10862729	Uleste	uleste	Río Negro	Uruguay	-32.5882	-57.8424	0	
10862737	Villa María	villa maria	Río Negro	Uruguay	-32.5600	-57.3763	0	
10862744	Santa Elisa	santa elisa	Río Negro	Uruguay	-32.4755	-58.1472	0	
10862746	Rabón	rabon	Paysandú	Uruguay	-32.5262	-57.9689	0	
10865074	Valdéz	valdez	Paysandú	Uruguay	-32.4648	-57.8081	0	
10865081	Arroyo Negro	arroyo negro	Paysandú	Uruguay	-32.4772	-57.5601	0	
10865092	Costa de Sacra	costa de sacra	Paysandú	Uruguay	-32.3575	-58.0340	0	
10865109	Pandule	pandule	Paysandú	Uruguay	-32.3846	-57.4629	0	
10865127	Termas del Almirón	termas del almiron	Paysandú	Uruguay	-32.3558	-57.2646	0	
10865144	Alonso	alonso	Paysandú	Uruguay	-32.3937	-56.7252	0	
10865335	Queguay Chico	queguay chico	Paysandú	Uruguay	-32.0864	-56.9152	0	
10865593	Sauce de Abajo	sauce de abajo	Paysandú	Uruguay	-32.1235	-57.6424	0	
10865630	Araújo	araujo	Paysandú	Uruguay	-31.9963	-57.7447	0	
10865634	Sauce de Buricayupí	sauce de buricayupi	Paysandú	Uruguay	-31.9979	-57.5388	0	
10866126	Termas de Guaviyú	termas de guaviyu	Paysandú	Uruguay	-31.8405	-57.8878	0	
10866292	Gallinal	gallinal	Paysandú	Uruguay	-31.8847	-57.4802	700	
10866397	El Empalme	el empalme	Tacuarembó	Uruguay	-31.8165	-56.2659	0	
10866400	Valle Edén	valle eden	Tacuarembó	Uruguay	-31.8223	-56.1751	0	
10866448	Paso del Parque	paso del parque	Salto	Uruguay	-31.7715	-57.0453	0	
10866526	Bella Vista	bella vista	Paysandú	Uruguay	-31.6623	-57.7198	0	
10866692	Rincón de Freitas	rincon de freitas	Tacuarembó	Uruguay	-31.6120	-56.1728	0	
10866703	Termas del Daymán	termas del dayman	Salto	Uruguay	-31.4526	-57.9079	0	
10866732	Puntas de Valentín	puntas de valentin	Salto	Uruguay	-31.4969	-57.1329	0	
10866750	Paso de las Cañas	paso de las canas	Salto	Uruguay	-31.4643	-56.9864	0	
10866757	Carumbé	carumbe	Salto	Uruguay	-31.5231	-56.6037	0	
10943547	Boca del Cufré	boca del cufre	San José	Uruguay	-34.4423	-57.1476	0	
10943548	Brisas del Plata	brisas del plata	Colonia	Uruguay	-34.4428	-57.1693	0	
10943549	Santa Regina	santa regina	Colonia	Uruguay	-34.4373	-57.1926	0	
10943553	La Boyada	la boyada	San José	Uruguay	-34.4074	-56.9877	0	
10943560	Rincón de Buschental	rincon de buschental	San José	Uruguay	-34.5885	-56.5265	0	
10943563	Valdéz Chico	valdez chico	San José	Uruguay	-34.5308	-56.6187	0	
10943567	Radial Ruta Tres	radial ruta tres	San José	Uruguay	-34.5508	-56.7604	0	
10943573	Villa María	villa maria	San José	Uruguay	-34.5154	-56.7614	0	
10943590	La Cuchilla	la cuchilla	San José	Uruguay	-34.3648	-56.5316	0	
10943621	Carreta Quemada	carreta quemada	San José	Uruguay	-34.1726	-56.5523	0	
10943644	Paso del Guaycurú	paso del guaycuru	San José	Uruguay	-33.9849	-56.9844	0	
10943661	Puntas del Rosario	puntas del rosario	Colonia	Uruguay	-33.9785	-57.1794	0	
10943699	La Concordia	la concordia	Soriano	Uruguay	-33.5651	-58.4265	0	
10943701	Chacras de Dolores	chacras de dolores	Soriano	Uruguay	-33.5542	-58.2109	0	
10943714	Palo Solo	palo solo	Soriano	Uruguay	-33.8289	-58.0235	0	
10943729	La Loma	la loma	Soriano	Uruguay	-33.4224	-58.3030	0	
10943734	Las Cañas	las canas	Río Negro	Uruguay	-33.1644	-58.3583	0	
10943738	Lares	lares	Soriano	Uruguay	-33.8336	-57.7996	0	
10943739	Pueblo Castillos	pueblo castillos	Soriano	Uruguay	-33.8501	-57.7475	0	
10943747	Zagarzazú	zagarzazu	Colonia	Uruguay	-33.9635	-58.3309	0	
10943749	Belgrano Sur	belgrano sur	Colonia	Uruguay	-33.9091	-58.3811	0	
10943750	Belgrano Norte	belgrano norte	Colonia	Uruguay	-33.8814	-58.3483	0	
10943752	Polancos	polancos	Colonia	Uruguay	-33.8778	-58.2760	0	
10943755	Víboras y Vacas	viboras y vacas	Colonia	Uruguay	-33.9293	-58.1984	0	
10943757	Juan González	juan gonzalez	Colonia	Uruguay	-34.0586	-58.1920	0	
10943758	Barrio Centenario	barrio centenario	Colonia	Uruguay	-34.0068	-58.2850	0	
10943760	San Roque	san roque	Colonia	Uruguay	-34.0384	-58.0641	0	
10943766	Sarandí Campana	sarandi campana	Colonia	Uruguay	-34.0361	-57.9562	0	
10943767	Santa Rosa	santa rosa	Colonia	Uruguay	-34.0845	-57.9961	0	
10943803	Bizcocho	bizcocho	Soriano	Uruguay	-33.4310	-58.1339	0	
10943825	Los Arrayanes	los arrayanes	Río Negro	Uruguay	-33.2332	-58.0385	0	
10943830	Colonia Díaz	colonia diaz	Soriano	Uruguay	-33.3271	-58.0378	0	
10943866	Rincón de Cololó	rincon de cololo	Soriano	Uruguay	-33.0455	-57.8722	0	
10943905	Cuchilla del Perdido	cuchilla del perdido	Soriano	Uruguay	-33.7208	-57.2649	0	
10943911	Juan Jackson	juan jackson	Soriano	Uruguay	-33.9144	-57.2285	0	
10943918	Santa Adelaida	santa adelaida	Flores	Uruguay	-33.7654	-57.1544	0	
10943925	Arenal Chico	arenal chico	Flores	Uruguay	-33.5785	-57.1102	0	
10943926	Puntas del Marincho	puntas del marincho	Flores	Uruguay	-33.5222	-57.0497	0	
10943927	Colonia Alemana	colonia alemana	Flores	Uruguay	-33.4618	-57.0252	0	
10943931	El Coronilla	el coronilla	Flores	Uruguay	-33.2608	-57.0770	0	
10944566	Barrio Artigas	barrio artigas	Salto	Uruguay	-31.3875	-57.8995	0	
10944567	La Bolsa	la bolsa	Salto	Uruguay	-31.4287	-57.7958	0	
10944648	La Pedrera	la pedrera	Tacuarembó	Uruguay	-31.7214	-56.0136	0	
10944664	Capón de la Yerba	capon de la yerba	Tacuarembó	Uruguay	-31.6164	-56.0502	0	
10944673	Parque José Luis	parque jose luis	Salto	Uruguay	-31.2896	-57.9430	0	
10944685	Colonia Itapebí	colonia itapebi	Salto	Uruguay	-31.3376	-57.4071	460	
10944737	Cerrilladas de Saucedo	cerrilladas de saucedo	Salto	Uruguay	-31.1393	-57.5206	0	
10944745	Paso Nuevo del Arapey	paso nuevo del arapey	Salto	Uruguay	-31.1269	-56.6634	0	
10944755	Chacras de Constitución	chacras de constitucion	Salto	Uruguay	-31.0725	-57.7893	0	
10944764	Bordenave	bordenave	Salto	Uruguay	-31.0835	-56.6868	0	
10944766	Cuchilla de Guaviyú	cuchilla de guaviyu	Salto	Uruguay	-31.0344	-56.6342	0	
10944773	El Espinillar	el espinillar	Salto	Uruguay	-30.9562	-57.8450	0	
10944862	Chacras de Belén	chacras de belen	Salto	Uruguay	-30.8074	-57.7737	0	
10944871	Cainsa Campo Tres	cainsa campo tres	Artigas	Uruguay	-30.4304	-57.7326	0	
10944874	Patitas	patitas	Artigas	Uruguay	-30.9074	-57.1896	0	
10944930	Guayubirá	guayubira	Artigas	Uruguay	-30.5046	-56.3933	0	
10944943	Colonia Brigadier General Rivera	colonia brigadier general rivera	Artigas	Uruguay	-30.4048	-56.5536	0	
10944947	Pintadito	pintadito	Artigas	Uruguay	-30.4322	-56.4567	0	
11102123	Los Laureles	los laureles	Santa Fe	Argentina	-29.3685	-59.7363	1519	
11102223	Gato Colorado	gato colorado	Santa Fe	Argentina	-28.0222	-61.1866	1412	
11146328	La Unión	la union	Buenos Aires	Argentina	-34.8756	-58.5419	24293	union ferroviaria
11147723	Ingeniero Pablo Nogués	ingeniero pablo nogues	Buenos Aires	Argentina	-34.4778	-58.7065	38470	
11148100	Villa Sarmiento	villa sarmiento	Buenos Aires	Argentina	-34.6336	-58.5705	17481	
11171779	Santa Ana	santa ana	Colonia	Uruguay	-34.4211	-57.5954	0	
11171780	El Ensueño	el ensueno	Colonia	Uruguay	-34.4237	-57.6025	0	
11171781	Boca del Rosario Oeste	boca del rosario oeste	Colonia	Uruguay	-34.4341	-57.3349	0	
11171782	Blanca Arena	blanca arena	Colonia	Uruguay	-34.4357	-57.2967	0	
11171783	Britópolis	britopolis	Colonia	Uruguay	-34.4328	-57.2713	0	
11171784	Fomento	fomento	Colonia	Uruguay	-34.4332	-57.2537	0	
11171785	Nuevo Torino	nuevo torino	Colonia	Uruguay	-34.3689	-57.2638	0	
11171788	Paso Hospital	paso hospital	Colonia	Uruguay	-34.1266	-57.6757	0	
11171790	Pastoreo	pastoreo	Colonia	Uruguay	-34.3314	-57.3513	0	
11171793	Piedra de los Indios	piedra de los indios	Colonia	Uruguay	-34.3770	-57.8415	0	
11171795	San Pedro Norte	san pedro norte	Colonia	Uruguay	-34.2837	-57.8277	0	
11171798	Colonia Cosmopolita	colonia cosmopolita	Colonia	Uruguay	-34.3848	-57.4019	0	
11171799	Barrancas Coloradas	barrancas coloradas	Colonia	Uruguay	-34.2418	-57.2209	0	
11171800	Rosario y Colla	rosario y colla	Colonia	Uruguay	-34.2753	-57.3350	0	
11171821	San Juan	san juan	Colonia	Uruguay	-34.2040	-57.7994	0	
11171826	El Bañado	el banado	Colonia	Uruguay	-34.1340	-57.9793	0	
11171827	Puntas de Juan González	puntas de juan gonzalez	Colonia	Uruguay	-34.1024	-57.9360	0	
11171828	Miguelete de Conchillas	miguelete de conchillas	Colonia	Uruguay	-34.1058	-57.8521	0	
11171835	Barker Norte	barker norte	Colonia	Uruguay	-34.2203	-57.4776	0	
11171837	Costa de Navarro	costa de navarro	Colonia	Uruguay	-34.2457	-57.3408	0	
11171838	Costa de Colla al Este	costa de colla al este	Colonia	Uruguay	-34.2476	-57.4097	0	
11171842	San Luis Sánchez	san luis sanchez	Colonia	Uruguay	-34.1728	-57.6732	0	
11171846	El Cuadro	el cuadro	Colonia	Uruguay	-34.1380	-57.7995	0	
11171868	Minas de Narancio	minas de narancio	Colonia	Uruguay	-34.1819	-57.9206	0	
11184422	Planaltina	planaltina		Brasil	-15.6179	-47.6487	189412	
11427402	Luis Eduardo Magalhães	luis eduardo magalhaes	Bahía	Brasil	-12.0909	-45.7850	107909	
11524096	Colonia San Lorenzo	colonia san lorenzo	Itapúa	Paraguay	-26.4932	-54.7999	2000	
11947989	Villa Mercedes	villa mercedes	Biobío	Chile	-37.4042	-71.9795	131936	
12035894	Pavón	pavon	Buenos Aires	Argentina	-36.7114	-56.7544	1637	
12035902	San Vicente	san vicente	Misiones	Argentina	-26.9963	-54.4770	29231	
12035905	América	america	Buenos Aires	Argentina	-35.4977	-62.9743	13619	
12035950	Arroyo de Los Patos	arroyo de los patos	Córdoba	Argentina	-31.7561	-65.0037	1000	
12076997	José C. Paz	jose c paz	Buenos Aires	Argentina	-34.5154	-58.7681	230208	
12432866	Itapoã	itapoa		Brasil	-15.7494	-47.7686	65408	
12432956	Jardim Botânico	jardim botanico		Brasil	-15.8653	-47.8148	77767	
12432965	Sobradinho II	sobradinho ii		Brasil	-15.6336	-47.8348	82785	
12432973	Santa Maria	santa maria		Brasil	-16.0310	-48.0293	116622	
12432977	Riacho Fundo II	riacho fundo ii		Brasil	-15.8981	-48.0467	105210	
12432979	Samambaia	samambaia		Brasil	-15.8823	-48.1043	218840	
12432982	Águas Claras	aguas claras		Brasil	-15.8397	-48.0267	128486	
12532158	Imbé	imbe	Río Grande del Sur	Brasil	-29.9331	-50.1063	0	
12553377	Nueve de Julio Kilómetro 20	nueve de julio kilometro 20	Misiones	Argentina	-26.4147	-54.4959	2333	9 de julio kilometro 20
12553462	Pozo Azul	pozo azul	Misiones	Argentina	-26.3464	-54.1516	3548	
12553483	Dos Hermanas	dos hermanas	Misiones	Argentina	-26.2932	-53.7562	2883	
12553522	Villa Roulet	villa roulet	Misiones	Argentina	-26.4433	-54.6392	1064	
12553591	Salto Encantado	salto encantado	Misiones	Argentina	-27.0873	-54.8334	4466	
12553633	Colonia Victoria	colonia victoria	Misiones	Argentina	-26.3312	-54.6214	2198	
12959044	Buriticupu	buriticupu	Maranhão	Brasil	-4.3212	-46.4547	55499	
12991858	Cidade Ocidental	cidade ocidental	Goiás	Brasil	-16.1097	-47.9326	91767	
13025086	São José do Sul	sao jose do sul	Río Grande del Sur	Brasil	-29.5386	-51.4847	2380	
13025116	Westfália	westfalia	Río Grande del Sur	Brasil	-29.4284	-51.7660	3098	
13025741	Eldorado do Sul	eldorado do sul	Río Grande del Sur	Brasil	-29.9993	-51.3082	0	
13029923	Capão do Cipó	capao do cipo	Río Grande del Sur	Brasil	-28.9343	-54.5556	3119	
13030016	União da Serra	uniao da serra	Río Grande del Sur	Brasil	-28.7530	-52.0156	0	
13036779	Santa Margarida do Sul	santa margarida do sul	Río Grande del Sur	Brasil	-30.3397	-54.0816	2596	
13405346	Bozano	bozano	Río Grande del Sur	Brasil	-28.3664	-53.7719	2151	
13411911	Palma Sola	palma sola	Artigas	Uruguay	-30.7108	-57.5382	0	
13411912	Cabellos	cabellos	Artigas	Uruguay	-30.7079	-57.3773	0	
13427850	Palmar	palmar	Rocha	Uruguay	-34.1785	-53.8243	0	
13428074	Salamanca	salamanca	Maldonado	Uruguay	-34.0888	-54.6175	0	
13429143	Ciudad del Plata	ciudad del plata	San José	Uruguay	-34.7528	-56.4211	0	
13429149	Cañada Grande	canada grande	San José	Uruguay	-34.4660	-56.7508	0	
13429171	Víboras	viboras	Colonia	Uruguay	-33.9375	-58.1061	0	
13429276	La Arena	la arena	Río Negro	Uruguay	-32.9990	-57.0122	0	
13429277	Sánchez Chico	sanchez chico	Río Negro	Uruguay	-32.8818	-57.7488	0	
13429384	Sauce Chico	sauce chico	Salto	Uruguay	-31.5457	-57.5658	0	
13429408	Sauce de Batoví	sauce de batovi	Tacuarembó	Uruguay	-31.8911	-56.0208	0	
13429409	La Aldea	la aldea	Tacuarembó	Uruguay	-31.7393	-56.0416	0	
13450915	São Sebastião	sao sebastiao		Brasil	-15.9029	-47.7761	98612	
13450916	Recanto das Emas	recanto das emas		Brasil	-15.9086	-48.0645	115550	
13452524	Rawson	rawson	San Juan	Argentina	-31.5819	-68.5421	130258	
13455684	Travesseiro	travesseiro	Río Grande del Sur	Brasil	-29.3199	-52.0647	0	
13508503	Arroyo Leyes	arroyo leyes	Santa Fe	Argentina	-31.5716	-60.5311	4257	rincon norte
13512576	Plano Piloto	plano piloto		Brasil	-15.7941	-47.8825	198697	
13561180	Linha Mazine	linha mazine	Río Grande del Sur	Brasil	-28.8200	-51.3482	0	
13665262	Ángel Gallardo	angel gallardo	Santa Fe	Argentina	-31.5608	-60.6773	1597	$towns$, E'\r?\n') as l, string_to_array(l, E'\t') as f;
