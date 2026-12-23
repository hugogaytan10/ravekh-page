export type AgentOrderSettings={Payment_Methods:string[];Pickup_Enabled:boolean;Delivery_Enabled:boolean;Delivery_Fee:number|null;Delivery_Zip_Codes:string[];Payment_Instructions:string;Delivery_Estimate:string};
export type OrderSettingsDraft={methods:string[];pickup:boolean;delivery:boolean;fee:string;zipCodes:string;paymentInstructions:string;estimate:string};
export const emptyOrderSettings=():OrderSettingsDraft=>({methods:[],pickup:false,delivery:false,fee:"",zipCodes:"",paymentInstructions:"",estimate:""});
export function orderSettingsDraft(value?:AgentOrderSettings|null):OrderSettingsDraft {
  return value?{methods:value.Payment_Methods||[],pickup:value.Pickup_Enabled,delivery:value.Delivery_Enabled,fee:value.Delivery_Fee==null?"":String(value.Delivery_Fee),zipCodes:(value.Delivery_Zip_Codes||[]).join(", "),paymentInstructions:value.Payment_Instructions||"",estimate:value.Delivery_Estimate||""}:emptyOrderSettings();
}
export function orderSettingsPayload(value:OrderSettingsDraft):AgentOrderSettings {
  if(value.fee.trim()!==""&&(!Number.isFinite(Number(value.fee))||Number(value.fee)<0))throw Error("Escribe una tarifa de envío válida.");
  return {Payment_Methods:value.methods,Pickup_Enabled:value.pickup,Delivery_Enabled:value.delivery,Delivery_Fee:value.fee.trim()===""?null:Number(value.fee),Delivery_Zip_Codes:value.zipCodes.split(/[,;\s]+/).filter(Boolean),Payment_Instructions:value.paymentInstructions.trim(),Delivery_Estimate:value.estimate.trim()};
}
export function CrmOrderSettingsFields({value,onChange}:{value:OrderSettingsDraft;onChange:(value:OrderSettingsDraft)=>void}){
  const methods=[["CASH","Efectivo"],["CARD","Tarjeta"],["TRANSFER","Transferencia"],["PAYMENT_LINK","Enlace de pago"]];
  return <fieldset><legend>Pagos y entrega de pedidos</legend>
    <p>El asistente solo ofrece lo configurado aquí. Elegir un pago no cobra ni genera un enlace automáticamente.</p>
    {methods.map(([key,label])=><label key={key}><input type="checkbox" checked={value.methods.includes(key)} onChange={event=>onChange({...value,methods:event.target.checked?[...value.methods,key]:value.methods.filter(item=>item!==key)})}/>{label}</label>)}
    <label>Indicaciones de pago para el cliente<textarea value={value.paymentInstructions} maxLength={1000} onChange={event=>onChange({...value,paymentInstructions:event.target.value})}/></label>
    <label><input type="checkbox" checked={value.pickup} onChange={event=>onChange({...value,pickup:event.target.checked})}/>Recoger en sucursal</label>
    <label><input type="checkbox" checked={value.delivery} onChange={event=>onChange({...value,delivery:event.target.checked})}/>Entrega a domicilio</label>
    {value.delivery&&<>
      <label>Tarifa fija de envío (MXN; 0 es gratis)<input type="number" min="0" max="999999.99" step="0.01" value={value.fee} onChange={event=>onChange({...value,fee:event.target.value})}/></label>
      <label>Códigos postales atendidos (separados por comas)<textarea value={value.zipCodes} maxLength={1000} onChange={event=>onChange({...value,zipCodes:event.target.value})}/></label>
      <label>Plazo de entrega informado al cliente (opcional)<input value={value.estimate} maxLength={120} onChange={event=>onChange({...value,estimate:event.target.value})}/></label>
      <p>Sin tarifa o cobertura configurada, el asistente no confirma envíos.</p>
    </>}
  </fieldset>;
}
