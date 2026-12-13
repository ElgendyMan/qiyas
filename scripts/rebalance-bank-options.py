#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""إعادة صياغة خيارات بنك الأسئلة بأطوال متقاربة (المرحلة 2f): 51 سؤالًا فروق أطوالها >15.
كل خيار هنا [عربي جديد, إنجليزي جديد] يستبدل النص القديم المقابل في ملف المصدر.
المعنى والصحة/الخطأ محفوظان؛ الهدف تقارب الأطوال داخل السؤال الواحد (≤ ~10 فرق)."""
import io, sys, re

# key → list of (old_ar, old_en, new_ar, new_en) للخيارات التي تُعاد صياغتها
R = {
"frontend:tech-04": [
 ("القيمة فقط مع تحويل النوع","The value only, with type conversion","القيمة فقط مع تحويل النوع","The value only, with type conversion"),
 ("القيمة والنوع دون تحويل","The value and the type, without conversion","القيمة والنوع دون تحويل","The value and the type, without conversion"),
 ("المرجع فقط","The reference only","قيمة مرجع العنصر فقط","The reference of the value only"),
 ("النوع فقط","The type only","نوع البيانات فقط دون قيمة","The data type only, without the value"),
],
"frontend:tech-07": [
 ("في أعمدة شبكية","Grid columns","تُرتَّب في أعمدة شبكية","Laid out in grid columns"),
 ("في مواضع مطلقة","Absolutely positioned","توضع في مواضع مطلقة","Positioned at absolute spots"),
 ("تُرتَّب بمرونة على محور رئيسي","Laid out flexibly along a main axis","تُرتَّب بمرونة على محور رئيسي","Laid out flexibly along a main axis"),
 ("عائمة","Floated","تصير عائمة مثل النص","Floating like inline text"),
],
"frontend:tech-15": [
 ("إضافة المؤشر cursor: pointer","Add cursor: pointer","إضافة المؤشر cursor: pointer","Add cursor: pointer"),
 ("تكبير حجم الخط","Increase the font size","تكبير حجم الخط قليلًا","Increase the font size a bit"),
 ("استبداله بعنصر button أصلي يدعم لوحة المفاتيح","Replace it with a native button element that supports the keyboard","استبداله بعنصر button أصلي للوحة المفاتيح","Replace it with a native button for the keyboard"),
 ("نقله إلى ترويسة الصفحة","Move it to the page header","نقله إلى ترويسة الصفحة العلوية","Move it up to the page header"),
],
"frontend:tech-16": [
 ("الانتقال إلى HTTPS","Switch to HTTPS","الانتقال إلى بروتوكول HTTPS","Switching the site to HTTPS"),
 ("تكبير حجم الخط","Increase the font size","تكبير حجم الخط في الصفحة","Increasing the page font size"),
 ("ضغط الصور","Compress images","ضغط ملفات صور الصفحة","Compressing the page images"),
 ("تأخير الطلب (debounce) حتى يتوقف المستخدم عن الكتابة","Debounce the request until the user stops typing","تأخير الطلب (debounce) حتى يتوقف الكتابة","Debouncing the request until typing stops"),
],
"frontend:tech-17": [
 ("حظر متصفحات الهواتف","Block mobile browsers","حظر متصفحات الهواتف كلها","Blocking every mobile browser"),
 ("اعتماد تصميم متجاوب بوحدات مرنة وعرض أقصى بدل العرض الثابت","Adopt a responsive layout with flexible units and a max-width instead of a fixed width","اعتماد تصميم متجاوب بوحدات مرنة وعرض أقصى","Adopting a responsive layout with flexible units and a max-width"),
 ("إخفاء الترويسة","Hide the header","إخفاء ترويسة الموقع كليًا","Hiding the site header entirely"),
 ("تكبير الصفحة بالكامل","Zoom the whole page","تكبير عرض الصفحة بالكامل","Zooming the whole page width"),
],
"frontend:lang-02": [
 ("معتمدة رسميًا","Officially approved","معتمدة رسميًا في المواصفة","Officially approved in the spec"),
 ("لم تعد موصى بها وقد تُزال لاحقًا","No longer recommended and may be removed later","لم تعد موصى بها وقد تُزال لاحقًا","No longer recommended and may be removed later"),
 ("مشفّرة","Encrypted","مشفّرة ومقيدة الاستخدام","Encrypted and restricted"),
 ("جديدة تمامًا","Brand new","مضافة حديثًا في المواصفة","Newly added to the spec"),
],
"frontend:lang-03": [
 ("Fix null check in user profile loader","Fix null check in user profile loader","Fix null check in user profile loader","Fix null check in user profile loader"),
 ("changes","changes","changes: user profile loader","changes: user profile loader"),
 ("fix","fix","fix the profile loader null","fix the profile loader null"),
 ("update stuff","update stuff","update the profile loader","update the profile loader"),
],
"frontend:beh-01": [
 ("إغلاق طلب الدمج","Close the pull request","إغلاق طلب الدمج دون رد","Closing the pull request with no reply"),
 ("الرد على كل نقطة بموضوعية وطلب التوضيح حيث يلزم","Address each point objectively and ask for clarification where needed","الرد على كل نقطة بموضوعية وطلب التوضيح","Addressing each point objectively and asking for clarification"),
 ("الرد بنفس القسوة","Reply with the same harshness","الرد بنفس القسوة على الزميل","Replying with the same harshness back"),
 ("تجاهل التعليقات والدمج مباشرة","Ignore the comments and merge anyway","تجاهل التعليقات والدمج المباشر","Ignoring the comments and merging anyway"),
],
"frontend:beh-02": [
 ("إخبار قائد الفريق الآن بالحالة الواقعية والخيارات المتاحة","Inform the team lead now with a realistic status and the available options","إخبار قائد الفريق الآن بالحالة والخيارات","Informing the team lead now with status and options"),
 ("الصمت والأمل في إنجازها","Stay silent and hope to finish it","الصمت والأمل في إنجازها لاحقًا","Staying silent and hoping to finish it"),
 ("رفعها إلى بيئة الإنتاج دون إخبار أحد","Deploy it to production without telling anyone","رفعها إلى الإنتاج دون إخبار أحد","Deploying it to production without telling anyone"),
 ("حذف الاختبارات حتى تنجح","Delete the tests so the build passes","حذف الاختبارات حتى ينجو البناء","Deleting the tests so the build passes"),
],
"frontend:beh-03": [
 ("التراجع عن تعديلاته دون إخباره","Revert their commits without telling them","التراجع عن تعديلاته دون إخباره","Reverting their commits without telling them"),
 ("إعادة كتابة كوده بصمت","Rewrite their code silently","إعادة كتابة كوده بصمت كامل","Rewriting their code silently"),
 ("الحديث معه مباشرة والاتفاق على فحص يمنع التكرار","Talk to them directly and agree on a check that prevents recurrence","الحديث معه مباشرة والاتفاق على فحص مانع","Talking to them directly and agreeing on a check"),
 ("الشكوى إلى المدير التنفيذي","Complain to the CEO","الشكوى إلى المدير التنفيذي فورًا","Complaining to the CEO right away"),
],
"frontend:beh-04": [
 ("تنفيذ التغيير بصمت","Implement the change silently","تنفيذ التغيير بصمت تام","Implementing the change silently"),
 ("التصعيد إلى المدير التنفيذي فورًا","Escalate to the CEO immediately","التصعيد إلى المدير التنفيذي فورًا","Escalating to the CEO immediately"),
 ("الرفض القاطع دون نقاش","Refuse outright without discussion","الرفض القاطع دون أي نقاش","Refusing outright without discussion"),
 ("توضيح أثر التغيير والتفاوض على النطاق مع الفريق وتوثيق القرار","Clarify the impact, negotiate scope with the team and document the decision","توضيح أثر التغيير والتفاوض على النطاق مع الفريق","Clarifying the impact and negotiating scope with the team"),
],
"frontend:beh-05": [
 ("الانتظار بصمت حتى الاثنين","Wait silently until Monday","الانتظار بصمت حتى صباح الاثنين","Waiting silently until Monday morning"),
 ("تقييم الأثر ورفع الأمر فورًا مع الأدلة","Assess the impact and raise it immediately with evidence","تقييم الأثر ورفع الأمر فورًا مع الأدلة","Assessing the impact and raising it with evidence"),
 ("إصلاحه دون إخبار أحد","Hotfix it without telling anyone","إصلاحه دون إخبار أحد من الفريق","Hotfixing it without telling anyone"),
 ("لوم زميل","Blame a teammate","لوم زميل من الفريق بالأمر","Blaming a teammate for it"),
],
"frontend:beh-06": [
 ("توضيح الأهداف مع الاثنين والاتفاق على قرار","Clarify the goals with both and agree on a decision","توضيح الأهداف مع الاثنين والاتفاق على قرار","Clarifying the goals with both and agreeing on a decision"),
 ("الاختيار عشوائيًا","Pick randomly","الاختيار عشوائيًا بين الاثنين","Picking randomly between the two"),
 ("اتباع الأعلى صوتًا","Follow the louder one","اتباع رأي الأعلى صوتًا","Following the louder voice"),
 ("تجاهل الاثنين","Ignore both","تجاهل رأي الاثنين معًا","Ignoring both opinions together"),
],
"support:tech-02": [
 ("إعادة تثبيت التطبيق","Reinstall the app","طلب إعادة تثبيت التطبيق","Asking them to reinstall the app"),
 ("تصعيد التذكرة فورًا","Escalate the ticket immediately","تصعيد التذكرة فورًا للمختص","Escalating the ticket immediately"),
 ("التحقق من الأساسيات: الاتصال، الرابط الصحيح، وحالة الحساب","Verify the basics: connection, correct URL and account status","التحقق من الأساسيات: الاتصال والرابط والحساب","Verifying the basics: connection, URL and account"),
 ("إصدار استرداد","Issue a refund","إصدار استرداد لقيمة الطلب","Issuing a refund for the order"),
],
"support:tech-04": [
 ("إغلاق التذكرة","Closing the ticket","إغلاق التذكرة دون حل","Closing the ticket without a fix"),
 ("تحويلها إلى مستوى أعلى أو مختص","Transferring it to a higher tier or a specialist","تحويلها إلى مستوى أعلى أو مختص","Transferring it to a higher tier or specialist"),
 ("حذف التذكرة","Deleting the ticket","حذف التذكرة من النظام كليًا","Deleting the ticket from the system"),
 ("إضافة وسم إضافي للتذكرة","Adding an extra tag to the ticket","إضافة وسم إضافي للتذكرة فقط","Only adding an extra tag to the ticket"),
],
"support:tech-06": [
 ("مضاهاة نبرته","Mirror their tone","مضاهاة نبرته الغاضبة","Mirroring their angry tone"),
 ("تجاهل النبرة والرد بنموذج جاف","Ignore the tone and reply with a dry template","تجاهل النبرة والرد بنموذج جاف","Ignoring the tone and replying with a template"),
 ("الاعتراف بانزعاجه والاعتذار عن الإزعاج ثم طرح حل","Acknowledge the frustration, apologize for the inconvenience then offer a fix","الاعتراف بانزعاجه والاعتذار ثم طرح حل","Acknowledging the frustration, apologizing and offering a fix"),
 ("تحذيره من الحظر","Warn them about being blocked","تحذيره من حظر الحساب","Warning them their account may be blocked"),
],
"support:tech-08": [
 ("أول تصعيد في اليوم","The first escalation of the day","أول تصعيد يصلك في اليوم","The first escalation of your day"),
 ("حل المشكلة في التفاعل الأول دون متابعة إضافية","Solving the issue in the first interaction without further follow-up","حل المشكلة في التفاعل الأول بلا متابعة","Solving the issue in the first interaction"),
 ("أول رد بنموذج جاهز","The first reply with a template","أول رد بنموذج جاهز مكرر","The first reply from a canned template"),
 ("إغلاق التذكرة دون رد","Closing the ticket without a reply","إغلاق التذكرة دون أي رد","Closing the ticket without a reply"),
],
"support:tech-10": [
 ("كلمة مرور","A password","كلمة مرور لحساب المستخدم","A password for a user account"),
 ("نوع من الحواسيب","A kind of laptop","نوع معين من أجهزة الحاسوب","A certain kind of computer device"),
 ("طريقة لتبادل البيانات بين برنامجين","A way for two programs to exchange data","طريقة لتبادل البيانات بين برنامجين","A way for two programs to exchange data"),
 ("خطة اشتراك","A subscription plan","خطة اشتراك مدفوعة في خدمة","A paid subscription plan"),
],
"support:tech-15": [
 ("الموافقة فورًا دون الرجوع لأحد","Approve immediately without consulting anyone","الموافقة فورًا دون الرجوع لأحد","Approving immediately without consulting anyone"),
 ("حظر الحساب","Block the account","حظر حساب العميل نهائيًا","Blocking the customer's account"),
 ("تجاهل الطلب","Ignore the request","تجاهل طلب العميل كليًا","Ignoring the customer's request"),
 ("شرح السياسة بوضوح وعرض البدائل المتاحة","Explain the policy clearly and offer the available alternatives","شرح السياسة بوضوح وعرض البدائل","Explaining the policy and offering alternatives"),
],
"support:tech-16": [
 ("الرد بأن المشكلة من جهتهما","Reply that the problem is on their side","الرد بأن المشكلة من جهتهما","Replying that it is on their side"),
 ("البحث عن حادث معروف وربط التذكرتين وإبلاغ الفريق","Look for a known incident, link the two tickets and inform the team","البحث عن حادث معروف وربط التذكرتين","Looking for a known incident and linking both tickets"),
 ("إغلاق التذاكر المكررة دون رد","Close the duplicates without a reply","إغلاق التذاكر المكررة دون رد","Closing the duplicates with no reply"),
 ("طلب إعادة التثبيت فقط","Only ask them to reinstall","طلب إعادة التثبيت من العميل","Only asking the customer to reinstall"),
],
"support:tech-17": [
 ("ضبط التوقعات وإعطاؤه رقم مرجعي والمتابعة في الوقت الموعود","Set expectations, give a reference number and follow up at the promised time","ضبط التوقعات وإعطاؤه رقم مرجعي للمتابعة","Setting expectations and giving a reference number"),
 ("وعده بأن المشكلة حُلّت","Promise that the issue is fixed","وعده بأن المشكلة حُلّت الآن","Promising that the issue is now fixed"),
 ("الانتظار بصمت","Wait silently","الانتظار بصمت حتى يكتب مجددًا","Waiting silently until they write again"),
 ("وسم التذكرة «تم الحل»","Mark the ticket as solved","وسم التذكرة «تم الحل» فورًا","Marking the ticket as solved at once"),
],
"support:lang-01": [
 ("هذه ليست مشكلتنا","That is not our problem","هذه ليست مشكلتنا إطلاقًا","That is simply not our problem"),
 ("لا","No","لا، لا يمكننا فعل شيء","No, there is nothing we can do"),
 ("اقرأ السياسة","Read the policy","اقرأ سياسة الاسترجاع","Go read the refund policy"),
 ("أتفهم انزعاجك؛ هذا ما يمكننا فعله في حالتك","I understand your concern; here is what we can do in your case","أتفهم انزعاجك؛ هذا ما يمكننا فعله","I understand your concern; here is what we can do"),
],
"support:lang-02": [
 ("أرسل لي التفاصيل","Send me the details","أرسل لي تفاصيل الطلب","Send me the order details"),
 ("هل يمكنك مشاركة رقم الطلب من فضلك؟","Could you please share the order number?","هل يمكنك مشاركة رقم الطلب من فضلك؟","Could you please share the order number?"),
 ("يجب أن ترسل لنا الرقم","You must send us the number","يجب أن ترسل لنا رقم الطلب","You must send us the order number"),
 ("أعطني رقم الطلب","Give me the order number","أعطني رقم الطلب الآن مباشرة","Give me the order number right now"),
],
"support:lang-03": [
 ("يبدو أن الملف لم يكتمل رفعه؛ لنجرّب مرة أخرى","It looks like the file did not finish uploading; let us try again","يبدو أن الملف لم يكتمل رفعه؛ لنجرّب مجددًا","It looks like the upload did not finish; let us retry"),
 ("لقد رفعت الملف بطريقة خاطئة","You uploaded the file the wrong way","لقد رفعت الملف بطريقة خاطئة","You uploaded the file the wrong way"),
 ("أنت كسرت الإعداد","You broke the setting","أنت كسرت إعداد المتصفح","You broke the browser setting"),
 ("هذا خطؤك","That is your mistake","هذا خطؤك وحدك بالكامل","That is entirely your own mistake"),
],
"support:lang-04": [
 ("يُرجى تنفيذ عملية إعادة تشغيل كاملة","Please carry out a complete restart operation","يُرجى تنفيذ إعادة تشغيل كاملة","Please carry out a full restart"),
 ("أعد التشغيل","Reboot","أعد تشغيل جهازك الآن","Reboot your device now"),
 ("أغلق التطبيق وافتحه من جديد","Close the app and open it again","أغلق التطبيق وافتحه من جديد","Close the app and open it again"),
 ("يرجى من فضلك إعادة تشغيل النظام","Kindly restart the system please","يرجى من فضلك إعادة تشغيل النظام","Kindly restart the system please"),
],
"support:lang-05": [
 ("لا نعلم","We do not know","لا نعلم حاليًا شيئًا","We do not currently know"),
 ("هذه ليست مشكلتنا","This is not our problem","هذه ليست مشكلتنا مطلقًا","This is not our problem at all"),
 ("انتظر","Wait","انتظر من فضلك ردنا","Just wait for our reply"),
 ("نعتذر عن الإزعاج، سنتواصل معك خلال 24 ساعة","We apologize for the inconvenience; we will contact you within 24 hours","نعتذر عن الإزعاج وسنتواصل خلال 24 ساعة","We apologize; we will contact you within 24 hours"),
],
"support:beh-01": [
 ("الرد عليه بالإساءة","Insult them back","الرد عليه بالإساءة نفسها","Insulting them right back"),
 ("الحفاظ على الهدوء ووضع حدّ محترم والالتزام بالسياسة","Stay calm, set a respectful boundary and follow the policy","الحفاظ على الهدوء ووضع حدّ محترم","Staying calm and setting a respectful boundary"),
 ("إغلاق الدردشة دون رد","Close the chat without a reply","إغلاق الدردشة دون أي رد","Closing the chat with no reply"),
 ("التحويل فورًا دون كلمة","Transfer immediately without a word","التحويل فورًا دون كلمة واحدة","Transferring immediately without a word"),
],
"support:beh-02": [
 ("تسليم الحالة بوضوح مع ملاحظات وضبط توقعات العميل","Hand the case over clearly with notes and set the customer's expectations","تسليم الحالة بوضوح مع ملاحظات مفيدة","Handing over clearly with useful notes"),
 ("وسمها «تم الحل»","Mark it solved","وسمها «تم الحل» فورًا","Marking it solved right away"),
 ("مغادرة القاعة بصمت","Leave silently","مغادرة القاعة بصمت تام","Leaving the room silently"),
 ("الوعد بمكالمة ونسيانها","Promise a call and forget it","الوعد بمكالمة ونسيانها لاحقًا","Promising a call and forgetting it"),
],
"support:beh-03": [
 ("اختلاق إجابة","Make up an answer","اختلاق إجابة مقنعة","Making up a convincing answer"),
 ("تخمين إجابة","Guess an answer","تخمين إجابة سريعة","Guessing a quick answer"),
 ("الاعتراف بأنك لست متأكدًا والرجوع إلى زميل أو قاعدة المعرفة","Say you are not sure and consult a colleague or the knowledge base","الاعتراف بعدم التأكد والرجوع لقاعدة المعرفة","Saying you are unsure and consulting the knowledge base"),
 ("تجاهل السؤال","Ignore the question","تجاهل سؤال العميل كليًا","Ignoring the question entirely"),
],
"support:beh-05": [
 ("لوم النظام","Blame the system","لوم النظام على الخطأ","Blaming the system for the error"),
 ("الاعتراف بالخطأ والاعتذار وإصلاحه وإبلاغ العميل","Own the mistake, apologize, fix it and inform the customer","الاعتراف بالخطأ والاعتذار وإصلاحه وإبلاغ العميل","Owning it, apologizing, fixing it and informing the customer"),
 ("الإنكار","Deny it","الإنكار التام للموقف","Denying that it happened"),
 ("تجاهل الشكوى","Ignore the complaint","تجاهل شكوى العميل نفسها","Ignoring the complaint itself"),
],
"support:beh-06": [
 ("عرض المساعدة بعد إنهاء تذكرتك العاجلة","Offer help after finishing your urgent ticket","عرض المساعدة بعد إنهاء تذكرتك العاجلة","Offering help after finishing your urgent ticket"),
 ("تجاهله","Ignore them","تجاهله تمامًا هذا اليوم","Ignoring them for the whole day"),
 ("الضحك على الموقف","Laugh about it","الضحك على الموقف أمامه","Laughing about it in front of them"),
 ("الشكوى إلى المدير","Complain to the manager","الشكوى إلى المدير مباشرة","Complaining to the manager directly"),
],
"support:beh-07": [
 ("تخطي الاستراحات","Skipping breaks","تخطي الاستراحات كليًا","Skipping breaks entirely"),
 ("الجدال مع العملاء","Arguing with customers","الجدال المستمر مع العملاء","Arguing with customers"),
 ("استراحات قصيرة مع ترتيب الأولويات","Short breaks with prioritization","استراحات قصيرة مع ترتيب الأولويات","Short breaks with prioritization"),
 ("شرب المزيد من القهوة فقط","Just drinking more coffee","شرب كميات أكبر من القهوة","Just drinking more coffee"),
],
"sales:tech-02": [
 ("قائمة أسعار المنتجات","A price list of the products","قائمة أسعار المنتجات الحالية","A price list of the products"),
 ("تقرير مصاريف الفريق","The team's expense report","تقرير مصاريف فريق المبيعات","The sales team's expense report"),
 ("المراحل التي يمر بها الاتفاق من العميل المحتمل حتى الإغلاق","The stages a deal passes through from lead to close","المراحل التي يمر بها الاتفاق من العميل حتى الإغلاق","The stages a deal passes through from lead to close"),
 ("عقد إطار العمل","A framework contract","عقد إطار عمل سنوي موقّع","A signed annual framework contract"),
],
"sales:tech-04": [
 ("بيع لعميل جديد بلا تواصل سابق","Selling to a new prospect with no prior contact","بيع لعميل جديد بلا تواصل سابق","Selling to a new prospect with no prior contact"),
 ("بيع نسخة أعلى أو إضافة لعميل حالي","Selling a higher tier or an add-on to an existing customer","بيع نسخة أعلى أو إضافة لعميل حالي","Selling a higher tier or an add-on to an existing customer"),
 ("خصم على الفاتورة","A discount on the invoice","خصم على قيمة الفاتورة الأخيرة","A discount on the last invoice"),
 ("استرداد المبلغ","Refunding the amount","استرداد قيمة الفاتورة كاملة","Refunding the full invoice amount"),
],
"sales:tech-05": [
 ("عدد الصفقات المكتسبة","Number of deals won","عدد الصفقات المكتسبة هذا الربع","Number of deals won this quarter"),
 ("عدد الموظفين","Number of employees","عدد الموظفين في الفريق","Number of employees on the team"),
 ("عدد المكالمات","Number of calls","عدد المكالمات هذا الشهر","Number of calls this month"),
 ("عدد العملاء المحتملين التسويقيين","Number of marketing leads","عدد العملاء المحتملين التسويقيين","Number of marketing leads"),
],
"sales:tech-07": [
 ("أي جهة اتصال في القائمة","Any contact on a list","أي جهة اتصال من القائمة","Any contact on a list"),
 ("من رفض الشراء سابقًا","Someone who refused to buy before","من رفض الشراء سابقًا","Someone who refused to buy before"),
 ("قارئ نشرة بريدية","A newsletter reader","قارئ نشرة بريدية منتظم","A regular newsletter reader"),
 ("من تتوفر فيه معايير متفق عليها: حاجة وملاءمة وميزانية","Someone matching agreed criteria: need, fit and budget","من تتوفر فيه معايير: حاجة وملاءمة وميزانية","Someone matching criteria: need, fit and budget"),
],
"sales:tech-09": [
 ("خصم على الصفقة","A discount on a deal","خصم على قيمة الصفقة","A discount on a deal"),
 ("خطوة في خط المبيعات تقع فيها الصفقة","A pipeline step a deal sits in","خطوة في خط المبيعات تقع فيها الصفقة","A pipeline step a deal sits in"),
 ("فاتورة","An invoice","فاتورة صادرة للعميل","An invoice issued to the customer"),
 ("قسم في الشركة","A company department","قسم داخل الشركة نفسها","A department inside the company"),
],
"sales:tech-15": [
 ("خفض السعر 50% فورًا","Drop the price by 50% immediately","خفض السعر 50% فورًا","Dropping the price by 50% immediately"),
 ("إنهاء المكالمة","End the call","إنهاء المكالمة على الفور","Ending the call at once"),
 ("فهم ما يقارنه وإعادة تركيز الحديث على القيمة","Understand what they are comparing and re-focus the talk on value","فهم ما يقارنه وإعادة التركيز على القيمة","Understanding the comparison and refocusing on value"),
 ("انتقاد المنافس","Criticize the competitor","انتقاد المنافس أمامه","Criticizing the competitor to them"),
],
"sales:tech-16": [
 ("حذف العميل المحتمل من النظام","Delete the lead from the system","حذف العميل المحتمل من النظام","Deleting the lead from the system"),
 ("وسمه «خاسر»","Mark it as lost","وسمه «خاسر» في النظام","Marking it as lost in the system"),
 ("الاتصال يوميًا","Call daily","الاتصال به يوميًا بدون موعد","Calling daily without an appointment"),
 ("الاتفاق على موعد وإرسال ملخص وطلب إذن لمتابعة خفيفة","Agree on a date, send a summary and ask permission for a light follow-up","الاتفاق على موعد وإرسال ملخص للمتابعة","Agreeing on a date and sending a summary"),
],
"sales:tech-17": [
 ("وعده بها على أي حال","Promise it anyway","وعده بها على أي حال","Promising it to them anyway"),
 ("الصراحة وعرض أقرب بديل متاح","Be transparent and offer the closest available alternative","الصراحة وعرض أقرب بديل متاح","Being transparent and offering the closest alternative"),
 ("تجاهل الطلب","Ignore the request","تجاهل طلبه نهائيًا","Ignoring the request entirely"),
 ("لوم فريق المنتج أمامه","Blame the product team in front of them","لوم فريق المنتج أمامه","Blaming the product team in front of them"),
],
"sales:lang-01": [
 ("اشترِ الآن!!!","Buy now!!!","اشترِ الآن بلا تفكير!!!","Buy right now without thinking!!!"),
 ("نحن الأفضل في المنطقة","We are the best in the region","نحن الأفضل في المنطقة كلها","We are the best in the whole region"),
 ("ملاحظة محددة عن عمل العميل المحتمل","A specific observation about the prospect's business","ملاحظة محددة عن عمل العميل المحتمل","A specific observation about the prospect's business"),
 ("تاريخ الشركة منذ 1995","The company's history since 1995","تاريخ الشركة منذ عام 1995","The company's history since 1995"),
],
"sales:lang-02": [
 ("أخبرني","Let me know","أخبرني متى تريد","Let me know when you want"),
 ("تواصل معنا ربما","Contact us maybe","تواصل معنا ربما لاحقًا","Maybe contact us later"),
 ("افعل ما يناسبك","Do what suits you","افعل ما يناسبك وحدك","Do whatever suits you alone"),
 ("احجز مكالمة مدتها 20 دقيقة الأسبوع القادم من هذا الرابط","Book a 20-minute call next week from this link","احجز مكالمة 20 دقيقة الأسبوع القادم من الرابط","Book a 20-minute call next week from this link"),
],
"sales:lang-03": [
 ("حلولنا مبتكرة متكاملة","Our solutions are innovative and integrated","حلولنا مبتكرة ومتكاملة","Our solutions are innovative and integrated"),
 ("توفّر هذه الخدمة 10 ساعات شهريًا لفريقك","This service saves your team 10 hours a month","توفّر الخدمة 10 ساعات شهريًا لفريقك","This service saves your team 10 hours a month"),
 ("الأفضل في المنطقة","The best in the region","الأفضل في المنطقة بأكملها","The best in the entire region"),
 ("جودة عالية وخدمة مميزة","High quality and distinguished service","جودة عالية وخدمة مميزة","High quality and distinguished service"),
],
"sales:lang-05": [
 ("بند في العقد","A contract clause","بند مكتوب في العقد","A clause written in the contract"),
 ("نموذج شكوى","A complaint form","نموذج شكوى رسمي مكتوب","A formal written complaint form"),
 ("سبب يمنع الشراء أو قلق يعرضه العميل","A reason not to buy or a concern the customer raises","سبب يمنع الشراء أو قلق يعرضه العميل","A reason not to buy or a concern raised"),
 ("خصم","A discount","خصم على قيمة العرض","A discount on the offer price"),
],
"sales:beh-01": [
 ("مغادرة الاجتماع فورًا","Leave immediately","مغادرة الاجتماع فورًا","Leaving the meeting immediately"),
 ("خفض السعر لإرضائه","Lower the price to please them","خفض السعر لإرضائه فورًا","Lowering the price to please them"),
 ("الرد بالسخرية","Respond with sarcasm","الرد بالسخرية منه","Responding with sarcasm"),
 ("الحفاظ على الاحترافية وجعل الاجتماع قصيرًا ومفيدًا","Stay professional and keep the meeting short and useful","الحفاظ على الاحترافية وجعل الاجتماع قصيرًا","Staying professional and keeping it short and useful"),
],
"sales:beh-02": [
 ("إخفاء ذلك حتى نهاية الربع","Hide it until the end of the quarter","إخفاء ذلك حتى نهاية الربع","Hiding it until the end of the quarter"),
 ("رفع الأمر مبكرًا مع خطة تعافٍ","Raise it early with a recovery plan","رفع الأمر مبكرًا مع خطة تعافٍ","Raising it early with a recovery plan"),
 ("لوم السوق","Blame the market","لوم السوق وحاله","Blaming the market conditions"),
 ("تضخيم الأرقام","Inflate the numbers","تضخيم الأرقام في التقرير","Inflating the numbers in the report"),
],
"sales:beh-03": [
 ("إشراك المدير واتباع القاعدة المتفق عليها","Involve the manager and follow the agreed rule","إشراك المدير واتباع القاعدة المتفق عليها","Involving the manager and following the agreed rule"),
 ("حذفهم","Delete them","حذفهم من النظام نهائيًا","Deleting them from the system"),
 ("تسليمهم بصمت","Hand them over silently","تسليمهم بصمت للزميل","Handing them over silently"),
 ("تغيير الملكية سرًّا","Change ownership secretly","تغيير الملكية سرًّا","Changing ownership secretly"),
],
"sales:beh-04": [
 ("وعده شفهيًا","Promise it verbally","وعده شفهيًا في الاجتماع","Promising it verbally in the meeting"),
 ("كتابته في العقد دون موافقة","Write it in the contract without approval","كتابته في العقد دون موافقة","Writing it into the contract without approval"),
 ("عدم الوعد وتوثيق ما هو ممكن","Do not promise and document what is possible","عدم الوعد وتوثيق ما هو ممكن","Not promising and documenting what is possible"),
 ("تجاهله","Ignore it","تجاهله في الاجتماع","Ignoring it during the meeting"),
],
"sales:beh-05": [
 ("الصمت","Go silent","الصمت التام حتى تنجلي","Going completely silent"),
 ("لوم العمليات","Blame operations","لوم فريق العمليات بالأمر","Blaming the operations team"),
 ("إلغاء الصفقة","Cancel the deal","إلغاء الصفقة بالكامل","Cancelling the whole deal"),
 ("إبلاغ العميل مبكرًا مع خطة واضحة","Inform the customer early with a clear plan","إبلاغ العميل مبكرًا مع خطة واضحة","Informing the customer early with a clear plan"),
],
"sales:beh-06": [
 ("إرسال كتيب والتوقف","Send a brochure and stop","إرسال كتيب والتوقف هناك","Sending a brochure and stopping there"),
 ("الاتفاق على تفاصيل محددة وموعد متابعة","Agree on specifics and a follow-up date","الاتفاق على تفاصيل محددة وموعد متابعة","Agreeing on specifics and a follow-up date"),
 ("الإصرار على اجتماع فوري","Insist on a meeting now","الإصرار على اجتماع فوري","Insisting on a meeting right now"),
 ("وسمه «خاسر»","Mark it as lost","وسمه «خاسر» دون نقاش","Marking it as lost without discussion"),
],
"sales:beh-07": [
 ("الصراحة المستمرة حول حدود المنتج","Consistent honesty about the product's limits","الصراحة المستمرة حول حدود المنتج","Consistent honesty about the product's limits"),
 ("خصومات متكررة","Frequent discounts","خصومات متكررة للعميل","Frequent discounts for customers"),
 ("مكالمات طويلة","Long calls","مكالمات طويلة متكررة","Long and frequent calls"),
 ("هدايا","Gifts","هدايا رمزية للعملاء","Symbolic gifts for customers"),
],
}

FILES = {
  "frontend": "packages/bank/src/frontend.ts",
  "support": "packages/bank/src/support.ts",
  "sales": "packages/bank/src/sales.ts",
}

def apply():
    import os
    for full_key, opts in R.items():
        prefix, _ = full_key.split(":", 1)
        path = FILES.get(prefix)
        if not path or not os.path.exists(path):
            print("skip missing", path); continue
        s = open(path, encoding="utf-8").read()
        missed = 0
        for (old_ar, old_en, new_ar, new_en) in opts:
            a = f'["{old_ar}", "{old_en}"]'
            b = f'["{new_ar}", "{new_en}"]'
            if a not in s:
                print(f"WARN not found in {path}: {a[:70]}")
                missed += 1
                continue
            s = s.replace(a, b, 1)
        open(path, "w", encoding="utf-8").write(s)
        print(f"{path}: {len(opts)-missed}/{len(opts)} applied")

if __name__ == "__main__":
    apply()
