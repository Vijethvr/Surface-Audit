/* Surface Measurement Assurance Protocol (SMAP) — original audit questions
 * inspired by publicly identified standard scopes; NOT verbatim ISO clauses.
 * Every edition is a candidate reference, not automatically a contractual rule.
 */
export const smapVersion="SMAP-2026.1";
export const smapStandards=[
 {id:"ISO-19011",designation:"ISO 19011:2026",title:"Guidelines for auditing management systems",role:"Audit conduct and review guidance",url:"https://www.iso.org/standard/19011",status:"published"},
 {id:"ISO-10012",designation:"ISO 10012:2026",title:"Quality management — Requirements for measurement management systems",role:"Measurement management",url:"https://committee.iso.org/standard/10012",status:"published"},
 {id:"ISO-17025",designation:"ISO/IEC 17025:2017",title:"General requirements for competence of testing and calibration laboratories",role:"Laboratory scope only",url:"https://www.iso.org/standard/66912.html",status:"published"},
 {id:"ISO-21920-1",designation:"ISO 21920-1:2021",title:"Surface texture: Profile — Indication of surface texture",role:"Profile specification",url:"https://www.iso.org/standard/72196.html",status:"published"},
 {id:"ISO-21920-2",designation:"ISO 21920-2:2021",title:"Surface texture: Profile — Terms, definitions and parameters",role:"Profile parameter interpretation",url:"https://www.iso.org/standard/72226.html",status:"published"},
 {id:"ISO-21920-3",designation:"ISO 21920-3:2021",title:"Surface texture: Profile — Specification operators",role:"Profile specification operators",url:"https://www.iso.org/standard/72228.html",status:"published"},
 {id:"ISO-25178-2",designation:"ISO 25178-2:2021",title:"Surface texture: Areal — Terms, definitions and surface texture parameters",role:"Areal parameters",url:"https://www.iso.org/standard/74591.html",status:"published"},
 {id:"ISO-25178-3",designation:"ISO 25178-3:2012",title:"Surface texture: Areal — Specification operators",role:"Areal specification operators; revision underway",url:"https://www.iso.org/standard/42895.html",status:"published"},
 {id:"ISO-25178-600",designation:"ISO 25178-600:2019",title:"Surface texture: Areal — Metrological characteristics for areal-topography measuring methods",role:"Areal instrument suitability",url:"https://www.iso.org/standard/67651.html",status:"published"},
 {id:"ISO-25178-700",designation:"ISO 25178-700:2022",title:"Surface texture: Areal — Calibration, adjustment and verification of areal instruments",role:"Areal instrument calibration",url:"https://www.iso.org/standard/78204.html",status:"published"},
 {id:"ISO-14253-1",designation:"ISO 14253-1:2017",title:"GPS — Inspection by measurement — Decision rules",role:"GPS conformity decisions where applicable",url:"https://www.iso.org/standard/70137.html",status:"published"},
 {id:"JCGM-100",designation:"JCGM 100:2008",title:"Evaluation of measurement data — Guide to the expression of uncertainty in measurement",role:"Uncertainty evaluation",url:"https://www.bipm.org/en/doi/10.59161/jcgm100-2008e",status:"published"},
 {id:"JCGM-200",designation:"JCGM 200:2012",title:"International vocabulary of metrology (VIM)",role:"Metrology terminology",url:"https://www.bipm.org/en/doi/10.59161/jcgm200-2012",status:"published"},
 {id:"JCGM-106",designation:"JCGM 106:2012",title:"Evaluation of measurement data — The role of measurement uncertainty in conformity assessment",role:"Conformity uncertainty context",url:"https://www.bipm.org/en/doi/10.59161/JCGM106-2012",status:"published"}
] as const;
export type StandardId=(typeof smapStandards)[number]["id"];
export const smapPhases=[
 {id:"P01",title:"Define the measurement problem",purpose:"Establish the measurand, specification, decision purpose and correct surface-texture system."},
 {id:"P02",title:"Review the measurement procedure",purpose:"Assess SOP suitability, strategy, settings, evaluation region and controlled deviations."},
 {id:"P03",title:"Verify instrument suitability",purpose:"Evaluate sensor principle, metrological characteristics and instrument limitations."},
 {id:"P04",title:"Calibration and traceability",purpose:"Examine calibration evidence, reference artifacts and verification strategy."},
 {id:"P05",title:"Execution and sampling",purpose:"Verify specimen identification, preparation, conditions and representative sampling."},
 {id:"P06",title:"Data processing",purpose:"Examine original data, filtering, outliers, form removal, parameters and software provenance."},
 {id:"P07",title:"Uncertainty and validation",purpose:"Test suitability of the measurement uncertainty model and validation evidence."},
 {id:"P08",title:"Conformity decision rules",purpose:"Verify specification comparisons, uncertainty treatment and decision logic."},
 {id:"P09",title:"Findings and corrective actions",purpose:"Substantiate technical gaps with requirements, evidence, cause and closure actions."},
 {id:"P10",title:"Independent review and reporting",purpose:"Complete defensible evidence chains, reviewer decisions, limitations and handoff."}
] as const;
export type MeasurementMode="PROFILE"|"AREAL";
export type SmapCriterion={code:string;text:string;phase:string;expectedEvidence:string;verificationMethod:string;
 standards:StandardId[];applicability:MeasurementMode;source:"ORIGINAL_SMAP_INTERPRETATION"};
type Draft={phase:string;title:string;expected:string;verify:string;refs:StandardId[]};
const shared:Draft[]=[
 {phase:"P01",title:"Intended measurement purpose, measurand and functional relevance recorded",expected:"Approved request, intended measurement result, use of data",verify:"Compare purpose, measurand and output with original measurement request",refs:["ISO-10012","JCGM-200"]},
 {phase:"P01",title:"Part identity, drawing revision, target texture characteristic and limits traceable",expected:"Controlled drawing or specification with revision and limits",verify:"Trace the exact part, parameter symbol, limits and document revision",refs:["ISO-10012"]},
 {phase:"P01",title:"Applicable contractual standard editions and customer deviations resolved",expected:"Applicability decision, customer specification and approved exceptions",verify:"Document the edition actually governing the job; latest edition is not automatically applicable",refs:["ISO-19011","ISO-10012"]},
 {phase:"P02",title:"Controlled measurement procedure is suitable for the intended purpose",expected:"SOP ID, version, method validation or suitability rationale",verify:"Inspect the method and demonstrate suitability for the actual surface and objective",refs:["ISO-10012","ISO-17025"]},
 {phase:"P02",title:"Measurement strategy and instrument configuration specified",expected:"Instrument settings, inspection plan, approved measurement strategy",verify:"Compare planned settings, probe or objective, and method to actual execution",refs:["ISO-10012"]},
 {phase:"P02",title:"Procedure deviations are recorded, evaluated and authorized",expected:"Deviation register and approval where applicable",verify:"Trace deviations to their effect on reported values and acceptance",refs:["ISO-19011","ISO-17025"]},
 {phase:"P03",title:"Sensor principle and measurement range suitable for the surface",expected:"Instrument technical characteristics, surface constraints and range selection",verify:"Challenge method limitations on steep slopes, reflectivity, material and geometry",refs:["ISO-10012"]},
 {phase:"P03",title:"Instrument resolution, noise and relevant characteristics established",expected:"Metrological characterization, performance tests and settings",verify:"Check relevant characteristics against required accuracy and feature scale",refs:["ISO-10012"]},
 {phase:"P04",title:"Instrument identity and status linked to actual measurement date",expected:"Instrument serial number, register, certificate, use date",verify:"Reconcile source records with actual instrument and date of use",refs:["ISO-10012","ISO-17025"]},
 {phase:"P04",title:"Reference artifact suitability and calibration chain examined",expected:"Reference artifact certificates, identification, uncertainties and scope",verify:"Check calibration chain, conditions and artifact applicability to measurement",refs:["ISO-17025","JCGM-200"]},
 {phase:"P04",title:"Intermediate checks and out-of-tolerance response evaluated",expected:"Verification records, control limits, drift handling and impact review",verify:"Check records covering the measurement period and response to failures",refs:["ISO-10012"]},
 {phase:"P05",title:"Workpiece identification and surface preparation reproducible",expected:"Part traceability, cleaning, fixturing and preparation records",verify:"Reconstruct the physical specimen and preparation conditions",refs:["ISO-10012"]},
 {phase:"P05",title:"Sampling plan justified for spatial variation and intended inference",expected:"Location map, orientation, counts, independent specimen identification",verify:"Distinguish repeated scans from independent specimens and justify coverage",refs:["ISO-10012"]},
 {phase:"P05",title:"Environmental conditions, stability and operator competence supported",expected:"Temperature/vibration checks, instrument log, personnel competence evidence",verify:"Reconcile conditions and operator qualification with the procedure",refs:["ISO-10012","ISO-17025"]},
 {phase:"P06",title:"Raw-data integrity, identifiers and processing history preserved",expected:"Original profiles/maps, source file IDs, immutable provenance or logs",verify:"Reproduce the transformation sequence and trace outputs back to originals",refs:["ISO-10012"]},
 {phase:"P06",title:"Form removal, missing data and artifact handling justified",expected:"Processing recipe, excluded points, form-removal approach and rationale",verify:"Compare raw and processed data for unjustified feature removal or alteration",refs:["ISO-10012"]},
 {phase:"P06",title:"Software version, parameters and repeatability of analysis recorded",expected:"Software build, settings, algorithm choices, reproducibility record",verify:"Reprocess representative raw data with the recorded settings",refs:["ISO-10012"]},
 {phase:"P07",title:"Uncertainty model is defined for the intended measurand",expected:"Measurement model, uncertainty budget and coverage assumptions",verify:"Inspect relevant components, correlations and applicability",refs:["JCGM-100","JCGM-200"]},
 {phase:"P07",title:"Sampling, repeatability, instrument and processing contributions considered",expected:"Studies, calibration uncertainty, sampling and processing sensitivity",verify:"Identify omitted material contributions and unjustified assumptions",refs:["JCGM-100"]},
 {phase:"P07",title:"Validation or independent verification supports method use",expected:"Reference comparisons, inter-operator/repeated measurements, validation report",verify:"Confirm independent evidence reflects the target texture and operating range",refs:["ISO-17025","ISO-10012"]},
 {phase:"P08",title:"Measured values and units trace to the correct specification",expected:"Results with units, part IDs, processing trace and tolerance comparison",verify:"Independently compare reported parameter values against applicable limits",refs:["ISO-14253-1","JCGM-200"]},
 {phase:"P08",title:"Documented decision rule includes uncertainty where applicable",expected:"Agreed acceptance rule, guard band, uncertainty and outcome justification",verify:"Test conforming, nonconforming and unresolved boundary scenarios",refs:["ISO-14253-1","JCGM-106"]},
 {phase:"P08",title:"Ambiguous or unsupported conformity statements are not presented as certain",expected:"Report wording, decision rule and unresolved result register",verify:"Check disclosures of uncertainty, limits and unresolved decisions",refs:["ISO-14253-1","JCGM-106"]},
 {phase:"P09",title:"Technical findings reference objective evidence and applicable criteria",expected:"Requirement-to-evidence chain and issue rationale",verify:"Separate missing evidence from demonstrated process nonconformity",refs:["ISO-19011"]},
 {phase:"P09",title:"Corrective actions, verification evidence and responsibility tracked",expected:"Actions, owners, due dates, root-cause analysis and evidence of verification",verify:"Check the corrective response addresses the actual technical failure",refs:["ISO-19011","ISO-10012"]},
 {phase:"P10",title:"Independent technical review checks evidence and unresolved limitations",expected:"Reviewer identity, competence, source pack and review trail",verify:"Reconstruct claims and confirm outstanding exceptions are visible",refs:["ISO-19011","ISO-17025"]},
 {phase:"P10",title:"Assessment and report remain reproducible and properly qualified",expected:"Versioned report, referenced source identifiers, conclusion limitations",verify:"Check every conclusion against accepted evidence and stated scope",refs:["ISO-19011","ISO-10012"]}
];
const profile:Draft[]=[
 {phase:"P01",title:"Profile texture indication interpreted from the applicable drawing",expected:"Specified profile parameters, tolerance, direction and specification operator",verify:"Resolve symbols and specification context before testing conformity",refs:["ISO-21920-1","ISO-21920-3"]},
 {phase:"P02",title:"Profile direction, measurement/evaluation length and selection rule justified",expected:"Sampling direction, evaluation length and procedural rationale",verify:"Compare acquisition plan to relevant profile specification operator",refs:["ISO-21920-3"]},
 {phase:"P03",title:"Profile instrument stylus/optical sensing limitations considered",expected:"Tip/objective configuration, feature access, resolution and suitability",verify:"Evaluate limitations of selected principle for actual topography",refs:["ISO-10012"]},
 {phase:"P06",title:"Profile filtering and parameter computation follow selected operator",expected:"Filter types, nesting indices/setting class, algorithm and outputs",verify:"Compare processing to specified operator and parameter definitions",refs:["ISO-21920-2","ISO-21920-3"]}
];
const areal:Draft[]=[
 {phase:"P01",title:"Areal texture specification, parameter and region interpreted",expected:"Specified S-parameters, tolerance, area and required operator",verify:"Confirm correct areal specification and units",refs:["ISO-25178-2","ISO-25178-3"]},
 {phase:"P02",title:"Areal scan field, lateral sampling and stitching choices justified",expected:"Measurement area, lateral grid, objective and stitching strategy",verify:"Test representativeness and limits of field selection",refs:["ISO-25178-3","ISO-25178-600"]},
 {phase:"P03",title:"Areal instrument metrological characteristics and checks evaluated",expected:"Relevant areal system metrological checks, settings and instrument records",verify:"Match instrument characteristics and validation to the intended topography",refs:["ISO-25178-600","ISO-25178-700"]},
 {phase:"P04",title:"Areal verification and adjustment records support intended use",expected:"Material-measure verification and calibration results with dates",verify:"Review relevant areal instrument checks against calibration approach",refs:["ISO-25178-700"]},
 {phase:"P06",title:"Areal filtering, form and S-parameter processing reproducible",expected:"S/L filtering settings, form removal, missing data and software recipe",verify:"Reprocess a representative map against defined operator",refs:["ISO-25178-2","ISO-25178-3"]}
];
export function smapCriteria(mode:MeasurementMode):SmapCriterion[]{
 const phases=smapPhases.map(p=>p.id);
 const all=[...shared,...(mode==="PROFILE"?profile:areal)];
 let n=0;return phases.flatMap(phase=>all.filter(c=>c.phase===phase).map(c=>({
  code:"SM"+(mode==="PROFILE"?"P":"A")+"-"+String(++n).padStart(2,"0"),
  text:c.title,phase,expectedEvidence:c.expected,verificationMethod:c.verify,
  standards:c.refs,applicability:mode,source:"ORIGINAL_SMAP_INTERPRETATION" as const
 })));
}
export function smapValidate(){
 const refs=new Set(smapStandards.map(s=>s.id));
 for(const mode of ["PROFILE","AREAL"] as const){
  const criteria=smapCriteria(mode);
  if(new Set(criteria.map(c=>c.code)).size!==criteria.length)throw Error("Duplicate SMAP codes");
  for(const phase of smapPhases)if(!criteria.some(c=>c.phase===phase.id))throw Error("Empty SMAP phase");
  for(const c of criteria)if(c.standards.some(id=>!refs.has(id)))throw Error("Unknown SMAP reference");
 }
 return true;
}
