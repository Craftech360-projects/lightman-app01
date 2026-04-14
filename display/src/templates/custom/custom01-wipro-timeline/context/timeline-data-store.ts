import type { TimelineData, DandelionConfig, TimelineMilestone } from '../types/timeline-data';

const STORAGE_KEY = 'wipro-timeline-data-v4';

/** Convert hex color (#rrggbb) to rgba glow string */
export function hexToGlow(hex: string, alpha = 0.4): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Derive decade string from year (e.g. 2007 → '2005', 1983 → '1975') */
export function yearToDecade(year: number): string {
  const base = Math.floor(year / 10) * 10;
  const decade = base + (year % 10 >= 5 ? 5 : -5);
  return String(decade < 1945 ? 1945 : decade);
}

const DEFAULT_DANDELIONS: DandelionConfig[] = [
  {
    sector: { id: 'Sustainability', label: 'Spirit of\nWipro', color: '#70a363', glowColor: 'rgba(112, 163, 99, 0.4)' },
    placement: { x: 360, y: 720, size: 380, delay: 0.8 },
  },
  {
    sector: { id: 'ConsumerCare', label: 'Wipro\nConsumer Care\nand Lighting', color: '#f58d53', glowColor: 'rgba(245, 141, 83, 0.4)' },
    placement: { x: 300, y: 1100, size: 330, delay: 1.6 },
  },
  {
    sector: { id: 'WiN', label: 'Wipro\nInfrastructure\nEngineering', color: '#7676b3', glowColor: 'rgba(118, 118, 179, 0.4)' },
    placement: { x: 80, y: 860, size: 310, delay: 1.2 },
  },
  {
    sector: { id: 'Foundation', label: 'Azim Premji\nFoundation', color: '#349bb3', glowColor: 'rgba(52, 155, 179, 0.4)' },
    placement: { x: 680, y: 830, size: 280, delay: 2.0 },
  },
  {
    sector: { id: 'General', label: 'The Wipro\nTimeline', color: '#f48182', glowColor: 'rgba(244, 129, 130, 0.4)' },
    placement: { x: 30, y: 160, size: 540, delay: 0.3 },
  },
];

const DEFAULT_MILESTONES: TimelineMilestone[] = [
  // -- General Company Timeline --
  { id: 'g1', year: 1945, description: 'Western India Vegetable Products Limited (WIVP) incorporated on 29 December', sectorId: 'General', decade: '1945' },
  { id: 'g2', year: 1946, description: 'Vanaspati factory comes up in Amalner, Maharashtra', sectorId: 'General', decade: '1945' },
  { id: 'g3', year: 1947, description: 'WIVP lists on the Bombay Stock Exchange on 13 June', sectorId: 'General', decade: '1945' },
  { id: 'g4', year: 1966, description: 'Founder Mohamedhusain Premji dies on 11 August', sectorId: 'General', decade: '1965' },
  { id: 'g5', year: 1966, description: 'Dr. Gulbanoo Premji appointed as Chairman', sectorId: 'General', decade: '1965' },
  { id: 'g6', year: 1966, description: 'Azim Premji, 21, returns from Stanford University to run the business', sectorId: 'General', decade: '1965' },
  { id: 'g7', year: 1968, description: 'Azim Premji appointed Managing Director', sectorId: 'General', decade: '1965' },
  { id: 'g8', year: 1971, description: 'Wipro Beliefs articulated', sectorId: 'General', decade: '1965' },
  { id: 'g9', year: 1976, description: 'The first diversification: Wintrol, a fluid power business, commences production in Peenya, Bangalore', sectorId: 'General', decade: '1975' },
  { id: 'g10', year: 1976, description: 'HQ moves to Nariman Point, Mumbai’s premier business district', sectorId: 'General', decade: '1975' },
  { id: 'g11', year: 1977, description: 'WIVP changes name to Wipro Products Ltd.', sectorId: 'General', decade: '1975' },
  { id: 'g12', year: 1979, description: 'Diversifies into Information Technology', sectorId: 'General', decade: '1975' },
  { id: 'g13', year: 1980, description: 'Sets up IT division in Bangalore with manufacturing facilities in Mysore', sectorId: 'General', decade: '1975' },
  { id: 'g14', year: 1980, description: 'Wipro PAT is $1.16 million', sectorId: 'General', decade: '1975' },
  { id: 'g15', year: 1981, description: 'Wipro Consumer starts using flexipacks for vanaspati, an industry first', sectorId: 'General', decade: '1975' },
  { id: 'g16', year: 1981, description: 'Wipro Infotech rolls out prototype of the minicomputer Series 86', sectorId: 'General', decade: '1975' },
  { id: 'g17', year: 1983, description: 'Dr. Gulbanoo Premji relinquishes chairmanship to Azim Premji', sectorId: 'General', decade: '1975' },
  { id: 'g18', year: 1983, description: 'Wipro Systems incorporated on July 14, to manufacture packaged software for export market', sectorId: 'General', decade: '1975' },
  { id: 'g19', year: 1984, description: 'Wipro Products Ltd. renamed Wipro Ltd.', sectorId: 'General', decade: '1975' },
  { id: 'g20', year: 1984, description: 'Wipro Consumer Products division sets up toilet soap production, with annual capacity of 10,000 tons', sectorId: 'General', decade: '1975' },
  { id: 'g21', year: 1984, description: 'Wipro Infotech launches computer peripherals with Epson, Japan', sectorId: 'General', decade: '1975' },
  { id: 'g22', year: 1986, description: 'Wipro Consumer Products division launches Santoor sandal-turmeric bath soap', sectorId: 'General', decade: '1985' },
  { id: 'g23', year: 1987, description: 'Wipro Infotech launches Series 386', sectorId: 'General', decade: '1985' },
  { id: 'g24', year: 1987, description: 'Wipro Systems rolls out project planning software InstaPlan in the US', sectorId: 'General', decade: '1985' },
  { id: 'g25', year: 1990, description: 'Wipro-GE joint venture set up to manufacture healthcare equipment; factory comes up in Bangalore', sectorId: 'General', decade: '1985' },
  { id: 'g26', year: 1990, description: 'Wipro Systems bags first big IT services account with GE', sectorId: 'General', decade: '1985' },
  { id: 'g27', year: 1991, description: 'Wipro Fluid Power ties up with Eaton Corp, USA', sectorId: 'General', decade: '1985' },
  { id: 'g28', year: 1991, description: 'Launches Wipro Lighting', sectorId: 'General', decade: '1985' },
  { id: 'g29', year: 1991, description: 'Wipro Infotech’s R&D begins ‘lab on hire’ operations', sectorId: 'General', decade: '1985' },
  { id: 'g30', year: 1992, description: 'Diversifies into financial services business with Wipro Finance', sectorId: 'General', decade: '1985' },
  { id: 'g31', year: 1993, description: 'Wipro Infotech and Wipro Systems come together as Wipro Infotech Group', sectorId: 'General', decade: '1985' },
  { id: 'g32', year: 1994, description: 'Ranks among top 50 publicly held corporations in India', sectorId: 'General', decade: '1985' },
  { id: 'g33', year: 1994, description: 'Wipro-BT, joint venture with British Telecom, set up', sectorId: 'General', decade: '1985' },
  { id: 'g34', year: 1996, description: 'Wipro-Acer joint venture set up', sectorId: 'General', decade: '1995' },
  { id: 'g35', year: 1996, description: 'Registered office of Wipro moves to Bangalore from Mumbai', sectorId: 'General', decade: '1995' },
  { id: 'g36', year: 1996, description: 'Takes up quality initiatives, wins top certificates under SEI-CMM and Six Sigma', sectorId: 'General', decade: '1995' },
  { id: 'g37', year: 1998, description: 'Becomes India’s largest publicly held software company', sectorId: 'General', decade: '1995' },
  { id: 'g38', year: 1998, description: 'Launches new brand identity with the Rainbow Flower', sectorId: 'General', decade: '1995' },
  { id: 'g39', year: 2000, description: 'Lists on the New York Stock Exchange on 19 October', sectorId: 'General', decade: '1995' },
  { id: 'g40', year: 2000, description: 'Turnover grows to ~$635 million from ~$176 million in 1990-91', sectorId: 'General', decade: '1995' },
  { id: 'g41', year: 2000, description: 'Wipro Applying Thought in Schools program launched in Bangalore in May 2001', sectorId: 'General', decade: '1995' },
  { id: 'g42', year: 2000, description: 'Azim Premji Foundation set up in March 2001', sectorId: 'General', decade: '1995' },
  { id: 'g43', year: 2000, description: 'First company globally to be assessed at PCMM level 5 in December 2001. This is the highest level of the People Capability Maturity Model.', sectorId: 'General', decade: '1995' },
  { id: 'g44', year: 2000, description: 'Employee headcount touches 14,000; 11,500 in IT business', sectorId: 'General', decade: '1995' },
  { id: 'g45', year: 2002, description: 'Acquires Spectramind, enters the emerging BPO market', sectorId: 'General', decade: '1995' },
  { id: 'g46', year: 2003, description: 'Wipro Consumer buys Glucovita, its first acquisition', sectorId: 'General', decade: '1995' },
  { id: 'g47', year: 2003, description: 'Wipro acquires Nervewire', sectorId: 'General', decade: '1995' },
  { id: 'g48', year: 2003, description: 'Crosses billion-dollar mark in IT business and at corporation level', sectorId: 'General', decade: '1995' },
  { id: 'g49', year: 2005, description: 'IT business revenue crosses $2 billion', sectorId: 'General', decade: '2005' },
  { id: 'g50', year: 2005, description: 'Wipro Ltd. employee headcount grows 4 times since 2000-2001 to touch 55,000; operations in 16 countries', sectorId: 'General', decade: '2005' },
  { id: 'g51', year: 2007, description: 'Rishad Premji joins Wipro in the BFSI vertical', sectorId: 'General', decade: '2005' },
  { id: 'g52', year: 2007, description: 'Wipro Consumer acquires Unza for $246 million', sectorId: 'General', decade: '2005' },
  { id: 'g53', year: 2008, description: 'Wipro Infrastructure Engineering (WIN, formerly Wintrol) launches Eco-Energy green business', sectorId: 'General', decade: '2005' },
  { id: 'g54', year: 2009, description: 'Wipro Consumer Care and Lighting Group (WCCLG) revenues cross $500 million; acquires Yardley in December', sectorId: 'General', decade: '2005' },
  { id: 'g55', year: 2009, description: 'Azim Premji transfers 9% of Wipro Ltd. shares to a Trust supporting his philanthropic entities at Azim Premji Foundation', sectorId: 'General', decade: '2005' },
  { id: 'g56', year: 2011, description: 'Wipro, a $7 billion enterprise, crosses $5 billion in revenues in IT services business', sectorId: 'General', decade: '2005' },
  { id: 'g57', year: 2012, description: 'Divests Sunflower brand', sectorId: 'General', decade: '2005' },
  { id: 'g58', year: 2013, description: 'Wipro Ltd. demerges to focus on IT services. Consumer, Infrastructure Engineering, Healthcare businesses grouped under privately held Wipro Enterprises Ltd.', sectorId: 'General', decade: '2005' },
  { id: 'g59', year: 2013, description: 'Wipro Ltd. employee headcount touches 140,000, serving 950 clients', sectorId: 'General', decade: '2005' },
  { id: 'g60', year: 2013, description: 'Azim Premji transfers an additional 12% Wipro Ltd. shares to the Trust', sectorId: 'General', decade: '2005' },
  { id: 'g61', year: 2014, description: 'Wipro Ventures launches $100 million fund for early and mid-stage start-ups', sectorId: 'General', decade: '2005' },
  { id: 'g62', year: 2014, description: 'Wipro Ltd. acquires Designit, the world’s second-largest strategic design firm', sectorId: 'General', decade: '2005' },
  { id: 'g63', year: 2014, description: 'Wipro Ltd. develops AI platform Wipro Holmes', sectorId: 'General', decade: '2005' },
  { id: 'g64', year: 2015, description: 'Azim Premji transfers additional economic benefits of 18% of shareholding in Wipro Ltd. to the Trust, which now holds a total 39% of shares of Wipro Ltd.', sectorId: 'General', decade: '2015' },
  { id: 'g65', year: 2017, description: 'WCCLG crosses $1 billion in revenue', sectorId: 'General', decade: '2015' },
  { id: 'g66', year: 2017, description: 'Santoor becomes number two brand in value in personal wash category in India', sectorId: 'General', decade: '2015' },
  { id: 'g67', year: 2017, description: 'Wipro recasts logo and values to mark new brand identity', sectorId: 'General', decade: '2015' },
  { id: 'g68', year: 2019, description: 'Total value of philanthropic endowment corpus is $21 billion (including 67% of economic ownership of Wipro Ltd.)', sectorId: 'General', decade: '2015' },
  { id: 'g69', year: 2019, description: 'Azim Premji retires as Chairman and Managing Director of Wipro Ltd.', sectorId: 'General', decade: '2015' },
  { id: 'g70', year: 2019, description: 'Rishad Premji appointed Executive Chairman of Wipro Ltd.', sectorId: 'General', decade: '2015' },
  { id: 'g71', year: 2021, description: 'Wipro’s headcount crosses 200,000 employees across 55 countries', sectorId: 'General', decade: '2015' },
  { id: 'g72', year: 2021, description: 'Wipro Ltd. surpasses the $10 billion milestone in IT services revenues', sectorId: 'General', decade: '2015' },
  { id: 'g73', year: 2025, description: 'Launches Wipro Intelligence, a suite of AI platforms and solutions, in October. Wipro Innovation Network is an integral part.', sectorId: 'General', decade: '2025' },
  { id: 'g74', year: 2025, description: 'Santoor becomes the largest selling personal wash brand in India', sectorId: 'General', decade: '2025' },
  { id: 'g75', year: 2025, description: 'Wipro celebrates 80 years, with nearly 50 years in technology, serving over a thousand clients globally across 65 countries', sectorId: 'General', decade: '2025' },
  // -- Wipro Consumer Care & Lighting --
  { id: 'cc1', year: 1945, description: 'Establishes an oil crushing unit at Amalner in Maharashtra', sectorId: 'ConsumerCare', decade: '1945' },
  { id: 'cc2', year: 1948, description: 'Vanaspati production begins with brands Sunflower, Kisan, and Camel; soap plant starts work, sells in Khandesh, Gujarat, Northern India', sectorId: 'ConsumerCare', decade: '1945' },
  { id: 'cc3', year: 1957, description: 'Branch offices open in Madhya Pradesh and Rajasthan', sectorId: 'ConsumerCare', decade: '1955' },
  { id: 'cc4', year: 1962, description: 'Solvent extraction plant set up in Amalner', sectorId: 'ConsumerCare', decade: '1955' },
  { id: 'cc5', year: 1966, description: 'Azim Premji, 21, returns from Stanford University to run the business', sectorId: 'ConsumerCare', decade: '1965' },
  { id: 'cc6', year: 1970, description: 'Vanaspati manufacture crosses 100 tons per day at Amalner', sectorId: 'ConsumerCare', decade: '1965' },
  { id: 'cc7', year: 1981, description: 'Introduces flexi packs for hydrogenated cooking medium, an industry-first in India', sectorId: 'ConsumerCare', decade: '1975' },
  { id: 'cc8', year: 1984, description: 'Launches leather products division; manufactures shoe uppers, shoes and garments for markets in USA, UK, West Germany and Japan', sectorId: 'ConsumerCare', decade: '1975' },
  { id: 'cc9', year: 1986, description: 'Launches Santoor, a sandal-turmeric bath soap', sectorId: 'ConsumerCare', decade: '1985' },
  { id: 'cc10', year: 1991, description: 'Establishes Wipro Lighting; launches baby care range Wipro Baby Soft', sectorId: 'ConsumerCare', decade: '1985' },
  { id: 'cc11', year: 1995, description: 'Launches Milk & Roses soap brand', sectorId: 'ConsumerCare', decade: '1995' },
  { id: 'cc12', year: 2003, description: 'Makes first acquisition with brand Glucovita; launches liquid detergent brand Wipro Safewash', sectorId: 'ConsumerCare', decade: '1995' },
  { id: 'cc13', year: 2004, description: 'Launches a furniture business', sectorId: 'ConsumerCare', decade: '1995' },
  { id: 'cc14', year: 2006, description: 'Acquires Chandrika, an Indian ayurvedic brand of handmade soap; lighting business makes first acquisition with North-West switches', sectorId: 'ConsumerCare', decade: '2005' },
  { id: 'cc15', year: 2007, description: 'Acquires Unza, one of the leading personal care companies in Southeast Asia', sectorId: 'ConsumerCare', decade: '2005' },
  { id: 'cc16', year: 2009, description: 'Acquires Yardley in India & Middle East Asia', sectorId: 'ConsumerCare', decade: '2005' },
  { id: 'cc17', year: 2011, description: 'Acquires soap brand Aramusk, and LED company Cleanray', sectorId: 'ConsumerCare', decade: '2005' },
  { id: 'cc18', year: 2012, description: 'Acquires Yardley for UK & Europe (except for Germany & Austria), and the LD Waxson group, a personal care company in Southeast Asia', sectorId: 'ConsumerCare', decade: '2005' },
  { id: 'cc19', year: 2016, description: 'Acquires Zhongshan Ma Er, a home and personal care company in southern China', sectorId: 'ConsumerCare', decade: '2015' },
  { id: 'cc20', year: 2019, description: 'Acquires Splash Corporation in the Phillippines and Canway Group based in Africa', sectorId: 'ConsumerCare', decade: '2015' },
  { id: 'cc21', year: 2022, description: 'Crosses the landmark of ₹10,000 crores in gross sales; establishes new segment, foraying in Foods business with the acquisition of brands Nirapara and Brahmins', sectorId: 'ConsumerCare', decade: '2015' },
  { id: 'cc22', year: 2023, description: 'Completes 15th acquisition, bringing in three brands, Jo, Doy, and Bacter Shield; launches Granamma, a range of traditional South Indian snacks', sectorId: 'ConsumerCare', decade: '2015' },
  { id: 'cc23', year: 2025, description: 'Santoor becomes the largest selling personal wash brand in India', sectorId: 'ConsumerCare', decade: '2025' },
  // -- Wipro Infrastructure Engineering --
  { id: 'w1', year: 1976, description: 'The company’s first diversification, Wintrol, commences manufacture of fluid power components in Peenya, Bangalore', sectorId: 'WiN', decade: '1975' },
  { id: 'w2', year: 1977, description: 'Switches from pneumatic to hydraulic cylinders for industrial applications', sectorId: 'WiN', decade: '1975' },
  { id: 'w3', year: 1982, description: 'Renamed Wipro Fluid Power', sectorId: 'WiN', decade: '1975' },
  { id: 'w4', year: 1994, description: 'Receives ISO-9001 certification', sectorId: 'WiN', decade: '1985' },
  { id: 'w5', year: 1995, description: 'Establishes second hydraulic cylinder manufacturing facility in Hindupur, Andhra Pradesh', sectorId: 'WiN', decade: '1995' },
  { id: 'w6', year: 2006, description: 'Establishes European footprint for hydraulic cylinders by acquiring Hydrauto Group, Sweden; establishes hydraulic cylinder manufacturing facility in Chennai; renamed Wipro Infrastructure Engineering', sectorId: 'WiN', decade: '2005' },
  { id: 'w7', year: 2008, description: 'Establishes Wipro Water for water and wastewater treatment', sectorId: 'WiN', decade: '2005' },
  { id: 'w8', year: 2011, description: 'Establishes a joint venture with Kawasaki Heavy Industries, Japan, to form Wipro Kawasaki Precision Machinery; forays into LATAM, acquires R.K.M Equipamentos Hidraulicos in Brazil; enters aerospace segment', sectorId: 'WiN', decade: '2005' },
  { id: 'w9', year: 2012, description: 'Establishes Wipro 3D for additive manufacturing', sectorId: 'WiN', decade: '2005' },
  { id: 'w10', year: 2013, description: 'Acquires S.C HERVIL S.A in Romania; establishes a Greenfield cylinder manufacturing facility in USA; invests in a 75,000 square feet SEZ facility in Devanahalli, Bangalore for the aerospace business', sectorId: 'WiN', decade: '2005' },
  { id: 'w11', year: 2016, description: 'Strengthens aerospace business through the acquisition of Israel based aviation and aero component manufacturer, HR Givon', sectorId: 'WiN', decade: '2015' },
  { id: 'w12', year: 2018, description: 'WIN Automation set up to enter industrial automation, acquires Incite Cam Centre', sectorId: 'WiN', decade: '2015' },
  { id: 'w13', year: 2021, description: 'Wipro PARI established through the acquisition of the largest Industrial Automation company in India – PARI', sectorId: 'WiN', decade: '2015' },
  { id: 'w14', year: 2022, description: 'Hochrainer, a German automation technology company, and Linecraft.ai, an industrial IOT product company become part of Wipro PARI', sectorId: 'WiN', decade: '2015' },
  { id: 'w15', year: 2023, description: 'Wipro Hydraulics establishes its first hydraulics manufacturing facility in Northern India, located in Jaipur, Rajasthan', sectorId: 'WiN', decade: '2015' },
  { id: 'w16', year: 2024, description: 'Wipro PARI completes the acquisition of Italy-based Ferretto Automation and Services SRL, strengthening its European footprint in warehouse automation; Wipro Hydraulics expands its presence in North America with the acquisition of Mailhot and JARP Industries in Canada, and Columbus Hydraulics in the US', sectorId: 'WiN', decade: '2015' },
  { id: 'w17', year: 2025, description: 'Establishes Wipro Electronic Materials business to strengthen India’s printed circuit board ecosystem', sectorId: 'WiN', decade: '2025' },
  // -- Spirit of Wipro --
  { id: 's1', year: 1984, description: 'Launch of Wipro Equity Reward Trust, the employee stock award program', sectorId: 'Sustainability', decade: '1975' },
  { id: 's2', year: 1995, description: 'First Wipro Academy of Software Excellence (WASE) program starts to provide rigorous academic exposure alongside practical professional learning to young engineers', sectorId: 'Sustainability', decade: '1995' },
  { id: 's3', year: 1999, description: 'Employee initiatives for disaster rehabilitation start with the building of a storm shelter in Odisha', sectorId: 'Sustainability', decade: '1995' },
  { id: 's4', year: 2001, description: 'Wipro Applying Thoughts in School program starts in Karnataka; Azim Premji Foundation set up; Wipro Cares sets up hospitals in earthquake-hit areas of Gujarat', sectorId: 'Sustainability', decade: '1995' },
  { id: 's5', year: 2002, description: 'Wipro Cares set up as formal structure for employee-led initiatives', sectorId: 'Sustainability', decade: '1995' },
  { id: 's6', year: 2004, description: 'Relief work in tsunami-hit areas of Tamil Nadu', sectorId: 'Sustainability', decade: '1995' },
  { id: 's7', year: 2006, description: 'Launch of Spirit of Wipro, and an annual run that celebrates this Spirit. A much-awaited annual tradition across the globe now, all employee contributions to the run are matched by Wipro Limited and the proceeds go towards local non-profit organizations', sectorId: 'Sustainability', decade: '2005' },
  { id: 's8', year: 2007, description: 'Formal launch of Eco Eye, the Wipro sustainability program; Launch of Mission 10x, as part of Quantum Innovation to improve engineering education', sectorId: 'Sustainability', decade: '2005' },
  { id: 's9', year: 2008, description: 'Wipro sets up two business divisions in 2008: a smart water utilities service now known as Wipro Water under Wipro Infrastructure Engineering and Eco Energy, a renewable energy division that later became part of the IT business', sectorId: 'Sustainability', decade: '2005' },
  { id: 's10', year: 2008, description: 'Launch of Women of Wipro Program to build a sustainable and growing network to mentor women leaders; the first Global Reporting Initiative based sustainability report is published; Wipro is rated as India\'s number one Green Brand and among the Top 5 Global Green brands in the world by Greenpeace\'s “Guide to Greener Electronics” ranking', sectorId: 'Sustainability', decade: '2005' },
  { id: 's11', year: 2009, description: 'Launch of Project Sanjeevani, Wipro’s first healthcare project, at Waluj, Aurangabad; Wipro joins the Dow Jones Sustainability Index (DJSI) and the Carbon Disclosure Project; launches the People With Disability Initiative to create accessible workplaces', sectorId: 'Sustainability', decade: '2005' },
  { id: 's12', year: 2011, description: 'Launch of Wipro Earthian, a sustainability education program for schools and colleges.', sectorId: 'Sustainability', decade: '2005' },
  { id: 's13', year: 2012, description: 'Signatory to United Nation Women’s Empowerment principles; Appointment of Disability Inclusion Charter Lead; Voluntary Self-declaration tool enabled; Women of Wipro (WoW) framework to enable mothers; contributes to the drafting of e-waste legislation in India', sectorId: 'Sustainability', decade: '2005' },
  { id: 's14', year: 2013, description: 'Starts Wipro Science Education Fellowship Program in the US; Wipro South Africa launches various social initiatives under Wipro Siyapha.', sectorId: 'Sustainability', decade: '2005' },
  { id: 's15', year: 2013, description: 'Launch of Wipro Kinesics, a sign language learning portal', sectorId: 'Sustainability', decade: '2005' },
  { id: 's16', year: 2014, description: 'Launches education program to support children with disabilities.', sectorId: 'Sustainability', decade: '2005' },
  { id: 's17', year: 2017, description: 'Launches Wipro Education Fellowship Program, an incubation program for early-stage education NGOs; Appointment of Global LGBTQ+ Charter Lead', sectorId: 'Sustainability', decade: '2015' },
  { id: 's18', year: 2018, description: 'Develops Equal Employment Opportunity Policy, Reasonable Accommodation policy (India & US), CREATE Framework to enable employees with disability, PRIDE Framework to enable LGBTQ+ employees; launch of Wipro Pride, an employee resource group for LGBTQ+ and allies.', sectorId: 'Sustainability', decade: '2015' },
  { id: 's19', year: 2019, description: 'Launch of Wipro Science Education Fellowship Program in UK; Azim Premji Foundation, Wipro Ltd and WEL commit over ₹2125 crore toward tackling the COVID-19 pandemic.', sectorId: 'Sustainability', decade: '2015' },
  { id: 's20', year: 2020, description: 'Becomes founding member of Transform to Net Zero Initiative that aims to reach the goal of zero net emissions in the global economy by 2040', sectorId: 'Sustainability', decade: '2015' },
  { id: 's21', year: 2022, description: 'Launches Sponsorship Program for Women Second Career Program, Affinity Group for Returning Mothers; develops global policy against LGBTQ+ discrimination, launch of Black Alliances Employee Resource Group and Veteran Employee Resource Group', sectorId: 'Sustainability', decade: '2015' },
  { id: 's22', year: 2024, description: 'Features as a DEI Lighthouse 2025 by World Economic Forum; Businessworld ranks Wipro #3 in listing of India\'s most sustainable companies; multiple global awards recognize Wipro as a diverse, equitable and empowering workplace', sectorId: 'Sustainability', decade: '2015' },
  // -- Azim Premji Foundation --
  { id: 'f1', year: 2000, description: 'Early work begins with a simple but powerful intent: to enable deep, lasting change in India\'s public education system', sectorId: 'Foundation', decade: '1995' },
  { id: 'f2', year: 2001, description: 'The Azim Premji Foundation is formally launched on January 16, with a vision to achieve pan-Indian and large-scale systemic impacts that could be replicated; starts first pogrammatic intervention in school education with Computer Aided Learning Program', sectorId: 'Foundation', decade: '1995' },
  { id: 'f3', year: 2002, description: 'Launches Accelerated Learning Programme in August; starts Learning Guarantee Programme', sectorId: 'Foundation', decade: '1995' },
  { id: 'f4', year: 2003, description: 'Starts Namma Shale in Karnataka', sectorId: 'Foundation', decade: '1995' },
  { id: 'f5', year: 2004, description: 'Undertakes Andhra Pradesh Randomised Evaluation studies and Child-friendly School Initiatives', sectorId: 'Foundation', decade: '1995' },
  { id: 'f6', year: 2006, description: 'Begins Technology for Education Programme', sectorId: 'Foundation', decade: '2005' },
  { id: 'f7', year: 2007, description: 'Starts Education for Children of Migrant Labour Programme; starts new model of Computer Aided Learning Programme', sectorId: 'Foundation', decade: '2005' },
  { id: 'f8', year: 2010, description: 'Work in the field is focused on improving the government school system in India, with special emphasis on the more disadvantaged areas of the country; sets up Azim Premji University in Bengaluru to nurture and train qualified, knowledgeable professionals in the education and development sectors', sectorId: 'Foundation', decade: '2005' },
  { id: 'f9', year: 2012, description: 'Starts Azim Premji Schools, our expression of the quality of K-12 education in India, as safe, inclusive and enriching spaces for children', sectorId: 'Foundation', decade: '2005' },
  { id: 'f10', year: 2014, description: 'Starts Grants initiative to improve the lives of the vulnerable and the marginalized', sectorId: 'Foundation', decade: '2005' },
  { id: 'f11', year: 2015, description: 'Expansion of field institutions and structured grant-making; contributes to the draft of the National Education Policy (NEP) 2019', sectorId: 'Foundation', decade: '2015' },
  { id: 'f12', year: 2020, description: 'Helps the civil society cope with the outcome of the COVID-19 pandemic; in collaboration with 500+ non-profits and state governments, delivers relief to over 60 lakh people- food, healthcare, cash and provided PPE, oxygen, and hospital infrastructure; contributes to National Education Policy 2020, particularly in areas related to foundational literacy, teacher education, and public systems strengthening', sectorId: 'Foundation', decade: '2015' },
  { id: 'f13', year: 2022, description: 'Expands in health and livelihoods; work begins on strengthening the public health system alongside a pioneering master’s programme in public health (MPH) at the Azim Premji University in Bhopal; supports not-for-profits that bring accessible healthcare to vulnerable communities.', sectorId: 'Foundation', decade: '2015' },
  { id: 'f14', year: 2024, description: 'Partners with the Government of Karnataka in July 2024 to support the nutritional enrichment of the mid-day meal programme in government and government-aided schools for three years', sectorId: 'Foundation', decade: '2015' },
  { id: 'f15', year: 2025, description: 'Launches the Azim Premji Scholarship initiative to support girl students in their pursuit of college education; partners with Christian Medical College Vellore to set up a new medical college and a teaching hospital on its Chittoor campus to offer value-based healthcare and medical education, primarily for the disadvantaged', sectorId: 'Foundation', decade: '2025' },
];

export function getDefaultData(): TimelineData {
  return {
    dandelions: DEFAULT_DANDELIONS.map((d) => ({
      sector: { ...d.sector },
      placement: { ...d.placement },
    })),
    milestones: DEFAULT_MILESTONES.map((m) => ({ ...m })),
  };
}

export function loadData(): TimelineData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as TimelineData;
      if (parsed.dandelions && parsed.milestones) {
        return parsed;
      }
    }
  } catch {
    // Fall through to defaults
  }
  return getDefaultData();
}

export function saveData(data: TimelineData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // localStorage full or unavailable — silently fail
  }
}

export function exportJson(data: TimelineData): string {
  return JSON.stringify(data, null, 2);
}

export function importJson(json: string): TimelineData {
  const parsed = JSON.parse(json) as TimelineData;
  if (!Array.isArray(parsed.dandelions) || !Array.isArray(parsed.milestones)) {
    throw new Error('Invalid timeline data format');
  }
  return parsed;
}
