import { emissionsColorScheme, qualifColorScheme } from './colors.js';

export const emissionsIndicatorsMeta = [
  {
    name: "Qualificació mitjana d'energia",
    value: 'mean_energy_qual',
    binOperation: 'ckmeans',
    colors: qualifColorScheme,
    distributionLabels: ['Edificis amb millor qualificació', 'Edificis amb pitjor qualificació'],
    colorScaleType: 'categoric',
    units: '',
    info: 'Mitjana de la qualificació energètica dels certificats de la zona. Les lletres es converteixen en números: 1 = A (més eficient) … 7 = G (menys eficient).',
    rankingPhrase: 'la mitjana de la qualificació energètica',
    histogram: { source: 'qual_energia', units: '' }
  },
  {
    name: "Qualificació mitjana d'emissions",
    value: 'mean_emissions_qual',
    binOperation: 'ckmeans',
    colors: qualifColorScheme,
    distributionLabels: ['Edificis amb millor qualificació', 'Edificis amb pitjor qualificació'],
    colorScaleType: 'categoric',
    units: '',
    info: "Mitjana de la qualificació d'emissions dels certificats de la zona. Les lletres es converteixen en números: 1 = A (menys emissions) … 7 = G (més emissions).",
    rankingPhrase: "la mitjana de la qualificació d'emissions",
    histogram: { source: 'qual_emissions', units: '' }
  },
  {
    name: "Mitjana d'emissions",
    value: 'mean_emissions',
    binOperation: 'ckmeans',
    colors: emissionsColorScheme,
    distributionLabels: ['Edificis amb menys emissions', 'Edificis amb més emissions'],
    colorScaleType: 'categoric',
    units: 'Kg C02',
    info: 'Mitjana de les emissions de CO2 per unitat de superfície de l’habitatge (Kg CO2/m²) calculada a partir de les emissions totals i la superfície construïda de cada habitatge.',
    rankingPhrase: "la mitjana d'emissions per m²",
    histogram: { source: 'emissions_de_co2', units: 'kg CO₂/m²' }
  },
  {
    name: 'Emissions totals',
    value: 'total_emissions',
    binOperation: 'logarithmic',
    colors: emissionsColorScheme,
    distributionLabels: ['Edificis amb menys emissions', 'Edificis amb més emissions'],
    colorScaleType: 'categoric',
    units: 'Gg C02',
    info: 'Emissions totals de CO2 per unitat de superfície de l’habitatge (Gg CO2/m²) calculada a partir de les emissions totals i la superfície construïda de cada habitatge.',
    rankingPhrase: 'les emissions totals',
    histogram: { source: 'emissions_totals', units: 'kg CO₂' }
  }
];

export const socEcIndicatorsMeta = [
  {
    name: 'Mitjana de la renda per unitat de consum (2022)',
    value: 'Media de la renta por unidad de consumo_2022',
    units: '€',
    distributionLabels: ['Pitjor mitjana de renda', 'Millor mitjana de renda'],
    levels: [true, true, false]
  },
  {
    name: 'Mediana de la renda per unitat de consum (2022)',
    value: 'Mediana de la renta por unidad de consumo_2022',
    units: '€',
    distributionLabels: ['Pitjor mediana de renda', 'Millor mediana de renda'],
    levels: [true, true, false]
  }
];
