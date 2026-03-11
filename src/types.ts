import { Type } from "@google/genai";

export interface TaxData {
  personalInfo: {
    firstName: string;
    lastName: string;
    ssn: string;
    dob: string;
    occupation: string;
    address: string;
    city: string;
    state: string;
    zip: string;
  };
  income: {
    w2: Array<{
      employerName: string;
      employerEin: string;
      wages: number;
      fedTaxWithheld: number;
      stateTaxWithheld: number;
      stateName: string;
    }>;
    interest1099INT: Array<{
      payerName: string;
      interestIncome: number;
    }>;
  };
  healthInsurance1095A: Array<{
    marketplaceId: string;
    policyNumber: string;
    issuerName: string;
    recipientName: string;
    recipientSsn: string;
    recipientDob: string;
    spouseName: string;
    spouseSsn: string;
    spouseDob: string;
    policyStartDate: string;
    policyTerminationDate: string;
    recipientAddress: {
      addressLine: string;
      aptNumber: string;
      city: string;
      state: string;
      zip: string;
      zipExt: string;
    };
    coveredIndividuals: Array<{
      name: string;
      ssn: string;
      dob: string;
      coverageStartDate: string;
      coverageTerminationDate: string;
    }>;
    monthlyData: Array<{
      month: string;
      enrollmentPremiums: number;
      slcspPremium: number;
      advancePayment: number;
    }>;
  }>;
  ctStateInfo: {
    ctTaxWithheld: number;
    ctAdjustedGrossIncome?: number;
    ctPropertyTaxCredit?: number;
  };
  deductions?: Array<{
    type: string;
    amount: number;
    description?: string;
  }>;
  credits?: Array<{
    type: string;
    amount: number;
    description?: string;
  }>;
  credentials?: Array<{
    site: string;
    username: string;
    password?: string;
    notes?: string;
  }>;
  filingStatus: "Single" | "Married Filing Jointly" | "Married Filing Separately" | "Head of Household" | "Qualifying Widow(er)";
  notes?: Array<{
    id: string;
    text: string;
    timestamp: string;
  }>;
  files?: Array<{
    id: string;
    name: string;
    type: string;
    timestamp: string;
  }>;
}

export interface TransactionLog {
  id: string;
  clientId: string;
  action: string;
  details: string;
  timestamp: string;
}

export interface Task {
  id: number;
  clientId: string;
  title: string;
  description: string | null;
  completed: boolean;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  client?: {
    id: string;
    name: string;
  };
}

export const TAX_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    personalInfo: {
      type: Type.OBJECT,
      properties: {
        firstName: { type: Type.STRING },
        lastName: { type: Type.STRING },
        ssn: { type: Type.STRING, description: "Social Security Number" },
        dob: { type: Type.STRING, description: "Date of Birth" },
        occupation: { type: Type.STRING },
        address: { type: Type.STRING },
        city: { type: Type.STRING },
        state: { type: Type.STRING },
        zip: { type: Type.STRING },
      },
      required: ["firstName", "lastName"],
    },
    income: {
      type: Type.OBJECT,
      properties: {
        w2: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              employerName: { type: Type.STRING },
              employerEin: { type: Type.STRING },
              wages: { type: Type.NUMBER },
              fedTaxWithheld: { type: Type.NUMBER },
              stateTaxWithheld: { type: Type.NUMBER },
              stateName: { type: Type.STRING },
            },
          },
        },
        interest1099INT: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              payerName: { type: Type.STRING },
              interestIncome: { type: Type.NUMBER },
            },
          },
        },
      },
    },
    healthInsurance1095A: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          marketplaceId: { type: Type.STRING },
          policyNumber: { type: Type.STRING },
          issuerName: { type: Type.STRING },
          recipientName: { type: Type.STRING },
          recipientSsn: { type: Type.STRING },
          recipientDob: { type: Type.STRING },
          spouseName: { type: Type.STRING },
          spouseSsn: { type: Type.STRING },
          spouseDob: { type: Type.STRING },
          policyStartDate: { type: Type.STRING },
          policyTerminationDate: { type: Type.STRING },
          recipientAddress: {
            type: Type.OBJECT,
            properties: {
              addressLine: { type: Type.STRING },
              aptNumber: { type: Type.STRING },
              city: { type: Type.STRING },
              state: { type: Type.STRING },
              zip: { type: Type.STRING },
              zipExt: { type: Type.STRING },
            }
          },
          coveredIndividuals: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                ssn: { type: Type.STRING },
                dob: { type: Type.STRING },
                coverageStartDate: { type: Type.STRING },
                coverageTerminationDate: { type: Type.STRING },
              }
            }
          },
          monthlyData: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                month: { type: Type.STRING },
                enrollmentPremiums: { type: Type.NUMBER },
                slcspPremium: { type: Type.NUMBER },
                advancePayment: { type: Type.NUMBER },
              }
            }
          }
        },
      },
    },
    ctStateInfo: {
      type: Type.OBJECT,
      properties: {
        ctTaxWithheld: { type: Type.NUMBER },
        ctAdjustedGrossIncome: { type: Type.NUMBER },
        ctPropertyTaxCredit: { type: Type.NUMBER },
      },
    },
    filingStatus: {
      type: Type.STRING,
      enum: ["Single", "Married Filing Jointly", "Married Filing Separately", "Head of Household", "Qualifying Widow(er)"],
    },
    deductions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, description: "Type of deduction (e.g., Student Loan Interest, Mortgage Interest, Charitable Contribution)" },
          amount: { type: Type.NUMBER },
          description: { type: Type.STRING },
        },
      },
    },
    credits: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING, description: "Type of tax credit (e.g., Child Tax Credit, Earned Income Credit)" },
          amount: { type: Type.NUMBER },
          description: { type: Type.STRING },
        },
      },
    },
  },
};
