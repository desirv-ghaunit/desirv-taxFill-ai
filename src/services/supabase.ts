import { supabase } from '../lib/supabase';
import { TaxData } from '../types';

export interface TaxDocumentMetadata {
  id?: string;
  user_id: string;
  file_name: string;
  status: 'pending' | 'processed' | 'error';
  created_at?: string;
}

export const supabaseService = {
  async saveTaxRecord(userId: string, fileName: string, data: TaxData) {
    // 1. Save document metadata
    const { data: doc, error: docError } = await supabase
      .from('tax_documents')
      .insert([
        { 
          user_id: userId, 
          file_name: fileName, 
          status: 'processed' 
        }
      ])
      .select()
      .single();

    if (docError) throw docError;

    // 2. Save extracted tax data
    const { error: dataError } = await supabase
      .from('tax_data')
      .insert([
        {
          document_id: doc.id,
          user_id: userId,
          extracted_info: data,
          personal_info: data.personalInfo,
          income_details: data.income
        }
      ]);

    if (dataError) throw dataError;

    return doc;
  },

  async getTaxRecords(userId: string) {
    const { data, error } = await supabase
      .from('tax_documents')
      .select(`
        *,
        tax_data (*)
      `)
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data;
  },

  async deleteTaxRecord(docId: string) {
    const { error } = await supabase
      .from('tax_documents')
      .delete()
      .eq('id', docId);

    if (error) throw error;
  },

  async updateTaxRecord(docId: string, name: string, data: TaxData) {
    // Update document metadata (e.g., name if we store it there, or just the extracted data)
    const { error: docError } = await supabase
      .from('tax_documents')
      .update({ file_name: name })
      .eq('id', docId);

    if (docError) throw docError;

    const { error: dataError } = await supabase
      .from('tax_data')
      .update({
        extracted_info: data,
        personal_info: data.personalInfo,
        income_details: data.income
      })
      .eq('document_id', docId);

    if (dataError) throw dataError;
  },

  async addNote(docId: string, userId: string, note: any) {
    // Assuming we have a notes table or we just update the JSON in tax_data
    // For simplicity, let's assume we update the JSON in tax_data
    const { data: currentData, error: fetchError } = await supabase
      .from('tax_data')
      .select('extracted_info')
      .eq('document_id', docId)
      .single();

    if (fetchError) throw fetchError;

    const updatedInfo = {
      ...currentData.extracted_info,
      notes: [...(currentData.extracted_info.notes || []), note]
    };

    const { error: updateError } = await supabase
      .from('tax_data')
      .update({ extracted_info: updatedInfo })
      .eq('document_id', docId);

    if (updateError) throw updateError;
  }
};
