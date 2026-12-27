import type { DocConfig, DocContext } from './types'
import {
  cleanExtractedChineseName,
  detectCorrectedTitle,
  extractCertificateNumberNearestTitle,
  extractProjectName,
  extractProjectNameAcceptanceCorrection,
  extractProductNameCertificate,
  extractReceiptNumber,
  extractReceiptNumberReview,
  extractVerifyCodeFromFilename,
} from './text.ts'
import {
  extractDateAcceptanceCorrection,
  extractDateCertificate,
  extractDateChange,
  extractDatePaymentNotice,
  extractDateReceipt,
  extractDateReviewNotice,
} from './dates.ts'

function chineseOnly(value: string | null): string | null {
  if (!value) return null
  const matches = value.match(/[\u4e00-\u9fff]+/g)
  return cleanExtractedChineseName(matches ? matches.join('') : value)
}

function techDocTitle(ctx: DocContext): string {
  const reference = ctx.getReference()
  if (!reference) throw new Error('同文件夹中未找到可参考的已命名文件')
  if (
    reference &&
    (reference.prefix === '（纠错后）注册证' || reference.prefix === '（纠错后）变更批件')
  ) {
    return ctx.docType === '技术要求' ? '（纠错后）技术要求' : '（纠错后）技术要求变更对比表'
  }
  return ctx.docType
}

function referenceField(ctx: DocContext, field: 'dateStr' | 'certNo' | 'productName'): string {
  const reference = ctx.getReference()
  if (!reference) throw new Error('同文件夹中未找到可参考的已命名文件')
  return reference[field]
}

export function buildDocConfigs(ctx: DocContext): Partial<Record<string, DocConfig>> {
  const configs: Partial<Record<string, DocConfig>> = {
    受理通知书: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      sourceFields: {
        receipt_no: {
          label: '受理号',
          extractors: [extractReceiptNumber],
          default: '未知受理号',
        },
        project_name: {
          label: '项目名称',
          extractors: [extractProjectName],
          postProcess: chineseOnly,
          default: '未知项目',
        },
      },
      customFields: {
        date_str: () => extractDateReceipt(ctx),
      },
      defaults: { date_str: '未知日期' },
      logFields: [
        ['受理号', 'receipt_no'],
        ['项目名称', 'project_name'],
        ['日期', 'date_str'],
      ],
      filenameParts: ['receipt_no', 'date_str', 'project_name', '受理通知书'],
    },
    缴费通知书: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      sourceFields: {
        receipt_no: {
          label: '受理号',
          extractors: [extractReceiptNumber],
          default: '未知',
        },
        project_name: {
          label: '项目名称',
          extractors: [extractProjectName],
          postProcess: chineseOnly,
          default: '未知',
        },
      },
      customFields: {
        date_str: () => extractDatePaymentNotice(ctx),
      },
      defaults: { date_str: '未知' },
      logFields: [
        ['受理号', 'receipt_no'],
        ['项目名称', 'project_name'],
        ['落款日期', 'date_str'],
      ],
      filenameParts: ['receipt_no', 'date_str', 'project_name', '缴费通知书'],
    },
    注册证: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      customFields: {
        cert_no: () => extractCertificateNumberNearestTitle(ctx),
        cert_doc_title: () => detectCorrectedTitle(ctx, '注册证'),
        date_str: () => extractDateCertificate(ctx, '注册证'),
        product_name: () => extractProductNameCertificate(ctx),
      },
      defaults: {
        cert_no: '未知注册证号',
        cert_doc_title: '注册证',
        date_str: '未知日期',
        product_name: '未知产品',
      },
      logFields: [
        ['证件类型', 'cert_doc_title'],
        ['注册证号', 'cert_no'],
        ['批准日期', 'date_str'],
        ['产品名称', 'product_name'],
      ],
      filenameParts: ['cert_doc_title', 'date_str', 'cert_no', 'product_name'],
    },
    审评补正通知书: {
      useNormal: true,
      useDeep: false,
      useOcr: true,
      customFields: {
        receipt_no: () => extractReceiptNumberReview(ctx),
        date_str: () => extractDateReviewNotice(ctx),
        product_name: () => extractProductNameCertificate(ctx),
      },
      defaults: { receipt_no: '未知', date_str: '未知', product_name: '未知' },
      logFields: [
        ['受理号', 'receipt_no'],
        ['落款日期', 'date_str'],
        ['产品名称', 'product_name'],
      ],
      filenameParts: ['receipt_no', 'date_str', 'product_name', '审评补正通知书'],
    },
    受理补正通知书: {
      useNormal: true,
      useDeep: false,
      useOcr: true,
      customFields: {
        verify_code: () => extractVerifyCodeFromFilename(ctx.fileName),
        date_str: () => extractDateAcceptanceCorrection(ctx),
        project_name: () => extractProjectNameAcceptanceCorrection(ctx),
      },
      defaults: { verify_code: '未知', date_str: '未知', project_name: '未知' },
      logFields: [
        ['校验码', 'verify_code'],
        ['落款日期', 'date_str'],
        ['项目名称', 'project_name'],
      ],
      filenameParts: ['verify_code', 'date_str', 'project_name', '补正通知书'],
    },
    变更批件: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      customFields: {
        cert_no: () => extractCertificateNumberNearestTitle(ctx),
        change_doc_title: () => detectCorrectedTitle(ctx, '变更批件'),
        date_str: () => extractDateChange(ctx),
        product_name: () => extractProductNameCertificate(ctx),
      },
      defaults: {
        cert_no: '未知注册证号',
        change_doc_title: '变更批件',
        date_str: '未知日期',
        product_name: '未知产品',
      },
      logFields: [
        ['批件类型', 'change_doc_title'],
        ['注册证号', 'cert_no'],
        ['批准日期', 'date_str'],
        ['产品名称', 'product_name'],
      ],
      filenameParts: ['change_doc_title', 'date_str', 'cert_no', 'product_name'],
    },
    技术要求变更对比表: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      customFields: {
        tech_doc_title: () => techDocTitle(ctx),
        date_str: () => referenceField(ctx, 'dateStr'),
        cert_no: () => referenceField(ctx, 'certNo'),
        product_name: () => referenceField(ctx, 'productName'),
      },
      defaults: {
        tech_doc_title: '技术要求变更对比表',
        date_str: '未知日期',
        cert_no: '未知注册证号',
        product_name: '未知产品',
      },
      logFields: [
        ['技术要求标题', 'tech_doc_title'],
        ['参考注册证号', 'cert_no'],
        ['参考日期', 'date_str'],
        ['参考产品名称', 'product_name'],
      ],
      filenameParts: ['tech_doc_title', 'date_str', 'cert_no', 'product_name'],
    },
    技术要求: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      customFields: {
        tech_doc_title: () => techDocTitle(ctx),
        date_str: () => referenceField(ctx, 'dateStr'),
        cert_no: () => referenceField(ctx, 'certNo'),
        product_name: () => referenceField(ctx, 'productName'),
      },
      defaults: {
        tech_doc_title: '技术要求',
        date_str: '未知日期',
        cert_no: '未知注册证号',
        product_name: '未知产品',
      },
      logFields: [
        ['技术要求标题', 'tech_doc_title'],
        ['参考注册证号', 'cert_no'],
        ['参考日期', 'date_str'],
        ['参考产品名称', 'product_name'],
      ],
      filenameParts: ['tech_doc_title', 'date_str', 'cert_no', 'product_name'],
    },
    预审查意见记录表: {
      useNormal: true,
      useDeep: true,
      useOcr: true,
      sourceFields: {
        receipt_no: {
          label: '受理号',
          extractors: [extractReceiptNumber],
          default: '未知受理号',
        },
      },
      defaults: {},
      logFields: [['受理号', 'receipt_no']],
      filenameParts: ['receipt_no', '预审查意见记录表'],
    },
  }
  return configs
}
