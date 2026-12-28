// ==============================================================================
// Tầng Dịch vụ Nghiệp vụ Chứng từ Thuế (Document Service)
// Hệ thống: ThuTra TNCN - Giai đoạn 2
// ==============================================================================

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PoolClient } from 'pg';
import { documentRepository } from '../repositories/document.repository';
import { profileRepository } from '../repositories/profile.repository';
import { userRepository } from '../repositories/user.repository';
import { ocrService } from './ocr.service';
import { 
  DocumentType, 
  VerificationStatus, 
  OcrStatus, 
  UploadDocumentDto, 
  ConfirmDocumentDto, 
  SyncTaxpayerProfileDto,
  DocumentListQueryDto, 
  DocumentResponseDto, 
  TaxDocumentDbEntity 
} from '../types/document.types';
import type { UserContext, AuthUserDto } from '../types/auth.types';
import { 
  NotFoundError, 
  ValidationError, 
  AppError 
} from '../errors/app-error';

export class DocumentService {
  /**
   * Chuyển đổi Entity cơ sở dữ liệu sang DTO phản hồi người dùng
   */
  private mapToResponseDto(entity: TaxDocumentDbEntity): DocumentResponseDto {
    const rawPayload = typeof entity.ocr_extracted_payload === 'string'
      ? JSON.parse(entity.ocr_extracted_payload)
      : entity.ocr_extracted_payload || (entity as any).extracted_data || {};

    return {
      id: entity.id,
      userId: entity.user_id,
      profileId: entity.profile_id,
      incomeSourceId: entity.income_source_id,
      docType: entity.doc_type as DocumentType,
      fileName: entity.file_name,
      fileUrl: entity.file_url,
      fileSizeBytes: Number(entity.file_size_bytes),
      mimeType: entity.mime_type,
      ocrStatus: entity.ocr_status as OcrStatus,
      ocrConfidence: Number(entity.ocr_confidence || 0),
      verificationStatus: entity.verification_status as VerificationStatus,
      extractedData: {
        tax_code_issuer: rawPayload.tax_code_issuer || '',
        issuer_name: rawPayload.issuer_name || '',
        document_number: rawPayload.document_number || '',
        serial_number: rawPayload.serial_number,
        gross_income: Number(rawPayload.gross_income || 0),
        tax_deducted: Number(rawPayload.tax_deducted || 0),
        insurance_deducted: rawPayload.insurance_deducted !== undefined ? Number(rawPayload.insurance_deducted) : undefined,
        taxable_income: rawPayload.taxable_income !== undefined ? Number(rawPayload.taxable_income) : undefined,
        employee_name: rawPayload.employee_name,
        employee_tax_code: rawPayload.employee_tax_code,
        employee_cccd: rawPayload.employee_cccd,
        employee_address: rawPayload.employee_address,
        employee_phone: rawPayload.employee_phone,
        employee_tax_code_or_cccd: rawPayload.employee_tax_code_or_cccd || rawPayload.employee_tax_code || rawPayload.employee_cccd,
        taxpayer_info: rawPayload.taxpayer_info || {
          fullName: rawPayload.employee_name,
          mst: rawPayload.employee_tax_code,
          cccd: rawPayload.employee_cccd,
          address: rawPayload.employee_address,
          phone: rawPayload.employee_phone,
        },
        tax_year: Number(rawPayload.tax_year || new Date().getFullYear()),
        confidence_score: Number(rawPayload.confidence_score || 0),
        needs_manual_review: Boolean(rawPayload.needs_manual_review),
        raw_text: rawPayload.raw_text,
        signer_info: rawPayload.signer_info,
        is_fallback: Boolean(rawPayload.is_fallback),
        fallback_reason: rawPayload.fallback_reason,
        extraction_tier: rawPayload.extraction_tier,
        validation_warnings: Array.isArray(rawPayload.validation_warnings) ? rawPayload.validation_warnings : [],
        low_confidence_fields: Array.isArray(rawPayload.low_confidence_fields) ? rawPayload.low_confidence_fields : [],
        field_confidences: rawPayload.field_confidences,
        is_duplicate: Boolean(rawPayload.is_duplicate),
        duplicate_warning: rawPayload.duplicate_warning,
      },
      isDigitalSignatureValid: Boolean(entity.is_digital_signature_valid),
      verifiedAt: entity.verified_at,
      createdAt: entity.created_at,
      retentionExpiresAt: entity.retention_expires_at,
    };
  }

  /**
   * Tính toán mã băm SHA-256 của tệp để kiểm tra tính toàn vẹn
   */
  private calculateFileSha256(filePath: string): string {
    try {
      const fileBuffer = fs.readFileSync(filePath);
      return crypto.createHash('sha256').update(fileBuffer).digest('hex');
    } catch {
      return '';
    }
  }

  /**
   * Upload chứng từ thuế mới, bóc tách OCR và lưu trữ vào database
   */
  public async uploadDocument(
    user: UserContext,
    file: Express.Multer.File,
    dto: UploadDocumentDto,
    client: PoolClient
  ): Promise<DocumentResponseDto> {
    const uploadOverallStart = Date.now();
    if (!file) {
      throw new ValidationError('Không tìm thấy tệp tải lên.', [
        { field: 'file', message: 'Tệp tin là bắt buộc.' },
      ]);
    }

    const docType = dto.docType || DocumentType.WITHHOLDING_TAX;
    const fileSizeKb = (file.size / 1024).toFixed(1);
    console.log(`[DocumentService Timing - Start] 📥 Bắt đầu xử lý tải tệp "${file.originalname}" (${fileSizeKb} KB, User: ${user.id})`);

    const profileStart = Date.now();
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    let profileId: string | null = null;
    let resolvedTaxYear = dto.taxYear || new Date().getFullYear();
    const IMMUTABLE_FILING_STATUSES = ['submitted', 'accepted', 'refund_processed'];

    if (dto.profileId && uuidPattern.test(dto.profileId)) {
      const profileCheck = await client.query<{ id: string; tax_year: number; filing_status: string }>(
        `SELECT id, tax_year, filing_status FROM tax_profiles WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [dto.profileId, user.id]
      );
      if (profileCheck.rows.length > 0) {
        if (IMMUTABLE_FILING_STATUSES.includes(profileCheck.rows[0].filing_status)) {
          try {
            if (file.path && fs.existsSync(file.path)) {
              fs.unlinkSync(file.path);
            }
          } catch {
          }
          throw new ValidationError(
            `Không thể tải lên chứng từ cho hồ sơ thuế đã nộp hoặc tiếp nhận chính thức (trạng thái: '${profileCheck.rows[0].filing_status}').`
          );
        }
        profileId = profileCheck.rows[0].id;
        resolvedTaxYear = Number(profileCheck.rows[0].tax_year) || resolvedTaxYear;
      }
    }

    try {
      const hashStart = Date.now();
      const fileHash = this.calculateFileSha256(file.path);
      const hashDuration = Date.now() - hashStart;
      console.log(`[DocumentService Timing - Hash] 🔑 Tính SHA-256 hoàn tất trong ${hashDuration}ms`);

      const ocrStart = Date.now();
      const ocrResult = await ocrService.extract(
        file.path,
        file.originalname,
        file.mimetype,
        docType
      );
      const ocrDuration = Date.now() - ocrStart;
      console.log(`[DocumentService Timing - OCR] 🧠 OCR Service hoàn tất trong ${ocrDuration}ms (Tier: ${ocrResult.extraction_tier}, Fallback: ${ocrResult.is_fallback})`);

      if (!profileId) {
        resolvedTaxYear = dto.taxYear || ocrResult.tax_year || resolvedTaxYear;
        profileId = await documentRepository.ensureTaxProfile(client, user.id, resolvedTaxYear);
        const ensuredProfile = await profileRepository.findById(client, profileId);
        if (ensuredProfile && IMMUTABLE_FILING_STATUSES.includes(ensuredProfile.filing_status)) {
          throw new ValidationError(
            `Không thể tải lên chứng từ cho hồ sơ thuế đã nộp hoặc tiếp nhận chính thức (trạng thái: '${ensuredProfile.filing_status}').`
          );
        }
      }
      const profileDuration = Date.now() - profileStart;

      const dupCheckStart = Date.now();
      try {
        const existingDuplicate = await documentRepository.findDuplicateDocument(client, user.id, {
          profileId,
          fileHashSha256: fileHash,
          taxCodeIssuer: ocrResult.tax_code_issuer,
          documentNumber: ocrResult.document_number,
          taxYear: resolvedTaxYear,
        });

        if (existingDuplicate) {
          ocrResult.is_duplicate = true;
          const dupMsg = `Cảnh báo: Phát hiện chứng từ có thể bị trùng lặp với tệp "${existingDuplicate.file_name}" (Số chứng từ: ${ocrResult.document_number || 'N/A'}, MST: ${ocrResult.tax_code_issuer}).`;
          ocrResult.duplicate_warning = dupMsg;
          if (!ocrResult.validation_warnings) {
            ocrResult.validation_warnings = [];
          }
          if (!ocrResult.validation_warnings.includes(dupMsg)) {
            ocrResult.validation_warnings.unshift(dupMsg);
          }
          ocrResult.needs_manual_review = true;
        }
      } catch (dupErr) {
        console.warn('[DocumentService] Cảnh báo kiểm tra trùng lặp:', dupErr);
      }
      const dupCheckDuration = Date.now() - dupCheckStart;

      const relativeFileUrl = `/storage/uploads/documents/${user.id}/${path.basename(file.path)}`;

      const dbSaveStart = Date.now();
      const createdEntity = await documentRepository.create(client, {
        userId: user.id,
        profileId,
        docType,
        fileName: file.originalname,
        fileUrl: relativeFileUrl,
        fileSizeBytes: file.size,
        mimeType: file.mimetype,
        fileHashSha256: fileHash,
        ocrConfidence: Math.round(ocrResult.confidence_score * 100),
        ocrExtractedPayload: ocrResult,
        isDigitalSignatureValid: Boolean(ocrResult.signer_info?.is_valid),
        certificateSerial: ocrResult.signer_info?.serial,
        signerOrganization: ocrResult.signer_info?.organization,
      });
      const dbSaveDuration = Date.now() - dbSaveStart;

      const totalDuration = Date.now() - uploadOverallStart;
      console.log(`[DocumentService Timing - Complete] 🎯 Hoàn tất lưu trữ & bóc tách chứng từ trong ${totalDuration}ms (Hash: ${hashDuration}ms, OCR: ${ocrDuration}ms, DupCheck: ${dupCheckDuration}ms, Profile: ${profileDuration}ms, DB: ${dbSaveDuration}ms)`);

      return this.mapToResponseDto(createdEntity);
    } catch (uploadErr) {
      try {
        if (file.path && fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
      } catch {
      }
      throw uploadErr;
    }
  }

  /**
   * Lấy danh sách chứng từ của người dùng (tự động lọc theo RLS session)
   */
  public async getDocuments(
    _user: UserContext,
    queryParams: DocumentListQueryDto,
    client: PoolClient
  ): Promise<{
    documents: DocumentResponseDto[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    const page = Math.max(1, queryParams.page || 1);
    const limit = Math.max(1, Math.min(100, queryParams.limit || 20));

    const { rows, total } = await documentRepository.findByUserId(client, queryParams);

    return {
      documents: rows.map((row) => this.mapToResponseDto(row)),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  /**
   * Lấy chi tiết một chứng từ
   * RLS bảo đảm người dùng khác không thể xem được (ném 404 để giấu ID)
   */
  public async getDocumentById(
    _user: UserContext,
    documentId: string,
    client: PoolClient
  ): Promise<DocumentResponseDto> {
    const entity = await documentRepository.findById(client, documentId);

    if (!entity) {
      throw new NotFoundError(
        'Không tìm thấy chứng từ thuế yêu cầu hoặc bạn không có quyền truy cập.'
      );
    }

    return this.mapToResponseDto(entity);
  }

  /**
   * Lấy đường dẫn tệp tin vật lý để phục vụ xem trước (preview) hoặc tải về
   */
  public async getDocumentFilePath(
    _user: UserContext,
    documentId: string,
    client: PoolClient
  ): Promise<{ absolutePath: string; fileName: string; mimeType: string }> {
    const entity = await documentRepository.findById(client, documentId);

    if (!entity) {
      throw new NotFoundError(
        'Không tìm thấy chứng từ thuế yêu cầu hoặc bạn không có quyền truy cập.'
      );
    }

    const relativePath = entity.file_url.replace(/^\//, '');
    const absolutePath = path.resolve(process.cwd(), relativePath);

    if (!fs.existsSync(absolutePath)) {
      throw new NotFoundError('Tệp tin chứng từ không tồn tại trên hệ thống lưu trữ.');
    }

    return {
      absolutePath,
      fileName: entity.file_name,
      mimeType: entity.mime_type,
    };
  }

  /**
   * Xác nhận số liệu sau khi người dùng đối chiếu ảnh gốc
   * Kiểm tra tính hợp lệ của số liệu tiền tệ & chuyển trạng thái sang verified_manual
   */
  public async confirmDocument(
    user: UserContext,
    documentId: string,
    dto: ConfirmDocumentDto,
    client: PoolClient
  ): Promise<DocumentResponseDto> {
    const existingDoc = await documentRepository.findById(client, documentId);
    if (!existingDoc) {
      throw new NotFoundError(
        'Không tìm thấy chứng từ thuế cần xác nhận hoặc bạn không có quyền truy cập.'
      );
    }

    if (existingDoc.profile_id) {
      const profile = await profileRepository.findById(client, existingDoc.profile_id);
      const IMMUTABLE_FILING_STATUSES = ['submitted', 'accepted', 'refund_processed'];
      if (profile && IMMUTABLE_FILING_STATUSES.includes(profile.filing_status)) {
        throw new ValidationError(
          `Không thể đối soát/chỉnh sửa chứng từ của hồ sơ thuế đã nộp hoặc tiếp nhận chính thức (trạng thái: '${profile.filing_status}').`
        );
      }
    }

    // 2. Xác thực số liệu tiền tệ nghiêm ngặt
    const errors: Array<{ field: string; message: string }> = [];

    const grossIncome = Number(dto.grossIncome);
    const taxDeducted = Number(dto.taxDeducted);
    const taxYear = Number(dto.taxYear);

    if (isNaN(grossIncome) || grossIncome < 0) {
      errors.push({
        field: 'grossIncome',
        message: 'Tổng thu nhập chịu thuế phải là số không âm (>= 0 VNĐ).',
      });
    }

    if (isNaN(taxDeducted) || taxDeducted < 0) {
      errors.push({
        field: 'taxDeducted',
        message: 'Số thuế đã khấu trừ phải là số không âm (>= 0 VNĐ).',
      });
    }

    if (!isNaN(grossIncome) && !isNaN(taxDeducted) && taxDeducted > grossIncome) {
      errors.push({
        field: 'taxDeducted',
        message: 'Số thuế đã khấu trừ không thể lớn hơn tổng thu nhập chịu thuế.',
      });
    }

    if (!dto.taxCodeIssuer || !dto.taxCodeIssuer.trim()) {
      errors.push({
        field: 'taxCodeIssuer',
        message: 'Mã số thuế đơn vị chi trả là bắt buộc.',
      });
    }

    if (!dto.issuerName || !dto.issuerName.trim()) {
      errors.push({
        field: 'issuerName',
        message: 'Tên tổ chức chi trả thu nhập là bắt buộc.',
      });
    }

    if (isNaN(taxYear) || taxYear < 2000 || taxYear > 2100) {
      errors.push({
        field: 'taxYear',
        message: 'Năm tính thuế phải nằm trong khoảng từ năm 2000 đến 2100.',
      });
    }

    if (errors.length > 0) {
      throw new ValidationError('Số liệu đối soát chứng từ không hợp lệ.', errors);
    }

    // 3. Cập nhật số liệu vào tax_documents
    const updatedEntity = await documentRepository.updateConfirmData(client, documentId, {
      issuerName: dto.issuerName.trim(),
      taxCodeIssuer: dto.taxCodeIssuer.trim(),
      documentNumber: dto.documentNumber?.trim(),
      grossIncome,
      taxDeducted,
      taxYear,
    });

    if (!updatedEntity) {
      throw new NotFoundError('Không thể cập nhật chứng từ thuế.');
    }

    // 4. Nếu là chứng từ khấu trừ thuế (Withholding Tax), tự động đồng bộ sang bảng income_sources
    if (
      existingDoc.doc_type === DocumentType.WITHHOLDING_TAX &&
      dto.createIncomeSource !== false &&
      existingDoc.profile_id
    ) {
      try {
        await documentRepository.syncIncomeSource(client, existingDoc.profile_id, user.id, {
          payerName: dto.issuerName.trim(),
          payerMst: dto.taxCodeIssuer.trim(),
          contractTitle: `Thu nhập theo chứng từ ${dto.documentNumber || existingDoc.file_name}`,
          totalTaxableIncome: grossIncome,
          taxWithheld: taxDeducted,
          eCertificateCode: dto.documentNumber,
        });
      } catch (err: any) {
        console.warn('[Sync Income Source Warning]:', err.message);
      }
    }

    // 5. Nếu có yêu cầu đồng bộ thông tin cá nhân kèm theo khi xác nhận chứng từ
    if (dto.syncTaxpayerProfile && dto.syncTaxpayerProfile.fieldsToSync?.length > 0) {
      try {
        await this.syncTaxpayerProfile(user, documentId, dto.syncTaxpayerProfile, client);
      } catch (syncErr: any) {
        console.warn('[Sync Taxpayer Profile Warning]:', syncErr.message);
      }
    }

    return this.mapToResponseDto(updatedEntity);
  }

  /**
   * Đồng bộ có chọn lọc các trường thông tin cá nhân từ chứng từ vào hồ sơ User
   */
  public async syncTaxpayerProfile(
    user: UserContext,
    documentId: string,
    dto: SyncTaxpayerProfileDto,
    client: PoolClient
  ): Promise<{
    updatedFields: string[];
    userProfile: AuthUserDto;
  }> {
    // 1. Kiểm tra tồn tại chứng từ và quyền sở hữu qua RLS
    const existingDoc = await documentRepository.findById(client, documentId);
    if (!existingDoc) {
      throw new NotFoundError(
        'Không tìm thấy chứng từ thuế yêu cầu hoặc bạn không có quyền truy cập.'
      );
    }

    if (!dto || !Array.isArray(dto.fieldsToSync)) {
      throw new ValidationError('Danh sách trường đồng bộ (fieldsToSync) phải là một mảng.');
    }

    const allowedFields = ['fullName', 'mst', 'cccd', 'address', 'phone'];
    const invalidField = dto.fieldsToSync.find((f) => !allowedFields.includes(f));
    if (invalidField) {
      throw new ValidationError(`Trường '${invalidField}' không hợp lệ để đồng bộ vào hồ sơ cá nhân.`);
    }

    const fieldsToSync = dto.fieldsToSync;
    const data = dto.taxpayerData || {};

    const updatePayload: {
      fullName?: string;
      mst?: string;
      cccd?: string;
      address?: string;
      phone?: string;
    } = {};

    const updatedFields: string[] = [];

    if (fieldsToSync.includes('fullName')) {
      const name = (data.fullName || '').trim();
      if (name.length < 2) {
        throw new ValidationError('Họ và tên người nộp thuế không hợp lệ (tối thiểu 2 ký tự).');
      }
      updatePayload.fullName = name;
      updatedFields.push('fullName');
    }

    if (fieldsToSync.includes('mst')) {
      const mst = (data.mst || '').trim();
      if (!/^[0-9]{10}(?:-[0-9]{3})?$/.test(mst)) {
        throw new ValidationError('Mã số thuế cá nhân phải gồm 10 hoặc 13 chữ số hợp lệ.');
      }
      updatePayload.mst = mst;
      updatedFields.push('mst');
    }

    if (fieldsToSync.includes('cccd')) {
      const cccd = (data.cccd || '').trim();
      if (!/^[0-9]{9,12}$/.test(cccd)) {
        throw new ValidationError('Số CCCD/CMND cá nhân phải gồm từ 9 đến 12 chữ số hợp lệ.');
      }
      updatePayload.cccd = cccd;
      updatedFields.push('cccd');
    }

    if (fieldsToSync.includes('address')) {
      const address = (data.address || '').trim();
      if (address) {
        updatePayload.address = address;
        updatedFields.push('address');
      }
    }

    if (fieldsToSync.includes('phone')) {
      const phone = (data.phone || '').trim();
      if (phone && !/^0[0-9]{9}$/.test(phone)) {
        throw new ValidationError('Số điện thoại phải gồm đúng 10 chữ số bắt đầu bằng số 0.');
      }
      if (phone) {
        updatePayload.phone = phone;
        updatedFields.push('phone');
      }
    }

    // Nếu không tick trường nào, lấy profile hiện tại trả về
    if (updatedFields.length === 0) {
      const currentProfile = await userRepository.findById(user.id, client);
      if (!currentProfile) {
        throw new NotFoundError('Không tìm thấy tài khoản người dùng.');
      }
      return {
        updatedFields: [],
        userProfile: currentProfile,
      };
    }

    const updatedUser = await userRepository.updateProfile(user.id, updatePayload, client);
    if (!updatedUser) {
      throw new NotFoundError('Không thể cập nhật hồ sơ cá nhân của người dùng.');
    }

    return {
      updatedFields,
      userProfile: updatedUser,
    };
  }

  /**
   * Xóa chứng từ thuế:
   * Thực hiện xóa toàn vẹn 2 chiều: Xóa DB trong transaction RLS -> Xóa file vật lý trên đĩa
   */
  public async deleteDocument(
    _user: UserContext,
    documentId: string,
    client: PoolClient
  ): Promise<{ success: true; message: string; deletedId: string }> {
    // 1. Kiểm tra tồn tại chứng từ trong database
    const existingDoc = await documentRepository.findById(client, documentId);
    if (!existingDoc) {
      throw new NotFoundError(
        'Không tìm thấy chứng từ cần xóa hoặc bạn không có quyền truy cập.'
      );
    }

    if (existingDoc.profile_id) {
      const profile = await profileRepository.findById(client, existingDoc.profile_id);
      const IMMUTABLE_FILING_STATUSES = ['submitted', 'accepted', 'refund_processed'];
      if (profile && IMMUTABLE_FILING_STATUSES.includes(profile.filing_status)) {
        throw new ValidationError(
          `Không thể xóa chứng từ của hồ sơ thuế đã nộp hoặc tiếp nhận chính thức (trạng thái: '${profile.filing_status}'). Toàn bộ chứng từ pháp lý đã được khóa lưu trữ bất biến.`
        );
      }
    }

    const extractedPayload = (existingDoc.ocr_extracted_payload as any) || {};
    const rawDocNum =
      typeof extractedPayload.document_number === 'string'
        ? extractedPayload.document_number.trim()
        : '';
    const unlinkCodes = Array.from(
      new Set([documentId, rawDocNum].filter((v) => Boolean(v) && v !== 'N/A'))
    );

    if (unlinkCodes.length > 0) {
      await client.query(
        existingDoc.profile_id
          ? `UPDATE income_sources
             SET e_certificate_code = NULL,
                 is_e_certificate_verified = false,
                 updated_at = CLOCK_TIMESTAMP()
             WHERE profile_id = $2
               AND user_id = current_app_user_id()
               AND e_certificate_code = ANY($1::text[])`
          : `UPDATE income_sources
             SET e_certificate_code = NULL,
                 is_e_certificate_verified = false,
                 updated_at = CLOCK_TIMESTAMP()
             WHERE user_id = current_app_user_id()
               AND e_certificate_code = ANY($1::text[])`,
        existingDoc.profile_id ? [unlinkCodes, existingDoc.profile_id] : [unlinkCodes]
      );
    }

    const isDeleted = await documentRepository.deleteById(client, documentId);
    if (!isDeleted) {
      throw new AppError('Xóa chứng từ không thành công trong cơ sở dữ liệu.', 500);
    }

    // 3. Dọn dẹp tệp tin vật lý trên đĩa cứng
    if (existingDoc.file_url) {
      try {
        // Chuyển relative URL về đường dẫn vật lý
        const relativePath = existingDoc.file_url.replace(/^\/storage\//, 'storage/');
        const physicalPath = path.resolve(process.cwd(), relativePath);

        if (fs.existsSync(physicalPath)) {
          fs.unlinkSync(physicalPath);
        }
      } catch (fileErr: any) {
        console.warn(`[File Cleanup Warning]: Không thể xóa tệp vật lý (${fileErr.message})`);
      }
    }

    return {
      success: true,
      message: 'Đã xóa chứng từ thuế và dọn dẹp tệp tin vật lý thành công.',
      deletedId: documentId,
    };
  }
}

export const documentService = new DocumentService();
